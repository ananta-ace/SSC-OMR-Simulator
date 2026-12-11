import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

type OmrLanguage = 'bn' | 'en';

interface TranslateQuestionInput {
  number: number;
  stimulusPrompt?: string;
  stimulusBody?: string;
  question: string;
  statements?: string[];
  subQuestion?: string;
  options: [string, string, string, string];
}

interface TranslateMetaInput {
  topLeftTag: string;
  boardTitle: string;
  examLabel: string;
  subjectName: string;
  syllabusLine: string;
  paperLine: string;
  durationText: string;
  specialNote: string;
}

interface TranslateRequestBody {
  targetLang: OmrLanguage;
  questions?: TranslateQuestionInput[];
  meta?: Partial<TranslateMetaInput>;
}

const aiClient = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const TRANSLATION_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'] as const;

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      const retryable = status === 503 || status === 500;
      if (!retryable || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt)));
    }
  }
  throw lastErr;
}

async function generateWithFallbackModel<T>(
  runner: (model: string) => Promise<T>
): Promise<T> {
  let lastErr: unknown;
  for (const model of TRANSLATION_MODELS) {
    try {
      return await withRetry(() => runner(model));
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : '';
      const canFallback =
        status === 429 ||
        status === 404 ||
        status === 503 ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('NOT_FOUND');
      if (!canFallback) {
        throw err;
      }
    }
  }
  throw lastErr;
}

async function translatePaperBundle(params: {
  questions: TranslateQuestionInput[];
  meta?: Partial<TranslateMetaInput>;
  targetLang: OmrLanguage;
}): Promise<{
  questions: TranslateQuestionInput[];
  meta?: Partial<TranslateMetaInput>;
}> {
  const { questions, meta, targetLang } = params;
  const hasMeta =
    Boolean(meta) &&
    Object.values(meta!).some((v) => typeof v === 'string' && v.trim().length > 0);

  if (questions.length === 0 && !hasMeta) {
    return { questions: [], meta };
  }

  const targetName = targetLang === 'bn' ? 'Bengali (Bangla)' : 'English';
  const directionNote =
    targetLang === 'bn'
      ? `Translate every question item and header metadata into natural, standard Bangladeshi SSC/HSC Board exam Bengali (বাংলা).
Rules:
- Keep each question's "number" field identical.
- Translate "stimulusPrompt" (e.g., "Read the stem and answer questions 4 and 5:" -> "উদ্দীপকটি পড়ে ৪ ও ৫ নং প্রশ্নের উত্তর দাও :"). Keep empty string if empty.
- Translate "stimulusBody" completely if non-empty.
- Translate "question" into clear exam Bengali.
- Translate each item in "statements" (Roman numeral points i, ii, iii) preserving meaning; keep empty array if none.
- Translate "subQuestion" (e.g., "Which one of the following is correct?" -> "নিচের কোনটি সঠিক?") if non-empty.
- Translate all 4 "options" cleanly; convert compound statement refs like "i & ii" to "i ও ii", "i, ii & iii" to "i, ii ও iii".
- Preserve mathematical equations, algebraic symbols (x, y, a, b, P, A, B, C), chemical formulas (H₂O, CO₂), units, and Roman numerals (i, ii, iii, iv).
- Translate header metadata fields using standard board terminology ("Multiple Choice Examination" -> "বহুনির্বাচনি অভীক্ষা", "20 Minutes" -> "২০ মিনিট", "First Paper" -> "প্রথম পত্র", "[According to 2026 Syllabus]" -> "[২০২৬ সালের সিলেবাস অনুযায়ী]"). Keep empty strings empty.`
      : `Translate every question item and header metadata into natural, standard Bangladeshi SSC/HSC English-Version Board exam English.
Rules:
- Keep each question's "number" field identical.
- Translate "stimulusPrompt" (e.g., "উদ্দীপকটি পড়ে ৪ ও ৫ নং প্রশ্নের উত্তর দাও :" -> "Read the stem and answer questions 4 and 5:"). Keep empty string if empty.
- Translate "stimulusBody" completely if non-empty.
- Translate "question" into clear exam English.
- Translate each item in "statements" (Roman numeral points i, ii, iii) preserving meaning; keep empty array if none.
- Translate "subQuestion" (e.g., "নিচের কোনটি ঠিক?" -> "Which one of the following is correct?") if non-empty.
- Translate all 4 "options" cleanly; convert compound statement refs like "i ও ii" to "i & ii", "i, ii ও iii" to "i, ii & iii", and convert Bengali digits inside English prose/numbers into standard ASCII digits (0-9).
- Preserve mathematical equations, algebraic symbols, chemical formulas, units, and Roman numerals (i, ii, iii, iv).
- Translate header metadata fields using standard board terminology ("বহুনির্বাচনি অভীক্ষা" -> "Multiple Choice Examination", "২০ মিনিট" -> "20 Minutes", "প্রথম পত্র" -> "First Paper", "[২০২৬ সালের সিলেবাস অনুযায়ী]" -> "[According to 2026 Syllabus]"). Keep empty strings empty.`;

  const payload = {
    ...(hasMeta ? { meta } : {}),
    questions,
  };

  const response = await generateWithFallbackModel((model) =>
    aiClient.models.generateContent({
      model,
      contents: `Target language: ${targetName}\n\n${directionNote}\n\nInput JSON:\n${JSON.stringify(
        payload
      )}`,
      config: {
        systemInstruction:
          'You are a bilingual Bangladeshi SSC/HSC Board exam translator. Return strictly valid JSON matching the schema, preserving array order and question numbers.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            meta: {
              type: Type.OBJECT,
              properties: {
                topLeftTag: { type: Type.STRING },
                boardTitle: { type: Type.STRING },
                examLabel: { type: Type.STRING },
                subjectName: { type: Type.STRING },
                syllabusLine: { type: Type.STRING },
                paperLine: { type: Type.STRING },
                durationText: { type: Type.STRING },
                specialNote: { type: Type.STRING },
              },
            },
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  number: { type: Type.INTEGER },
                  stimulusPrompt: { type: Type.STRING },
                  stimulusBody: { type: Type.STRING },
                  question: { type: Type.STRING },
                  statements: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  subQuestion: { type: Type.STRING },
                  options: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['number', 'question', 'options'],
              },
            },
          },
          required: ['questions'],
        },
      },
    })
  );

  const rawJson = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson) as {
    meta?: Partial<TranslateMetaInput>;
    questions?: Array<{
      number: number;
      stimulusPrompt?: string;
      stimulusBody?: string;
      question: string;
      statements?: string[];
      subQuestion?: string;
      options: string[];
    }>;
  };

  const parsedQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
  const translatedQuestions = questions.map((orig, idx) => {
    const t = parsedQuestions.find((p) => p.number === orig.number) ?? parsedQuestions[idx];
    if (!t) return orig;
    const opts = Array.isArray(t.options) ? t.options : orig.options;
    return {
      number: orig.number,
      ...(orig.stimulusPrompt
        ? { stimulusPrompt: (t.stimulusPrompt || orig.stimulusPrompt).trim() }
        : {}),
      ...(orig.stimulusBody
        ? { stimulusBody: (t.stimulusBody || orig.stimulusBody).trim() }
        : {}),
      question: (t.question || orig.question).trim(),
      ...(orig.statements && orig.statements.length > 0
        ? {
            statements: orig.statements.map((s, si) =>
              (t.statements?.[si] || s).trim()
            ),
          }
        : {}),
      ...(orig.subQuestion
        ? { subQuestion: (t.subQuestion || orig.subQuestion).trim() }
        : {}),
      options: [
        (opts[0] ?? orig.options[0]).trim(),
        (opts[1] ?? orig.options[1]).trim(),
        (opts[2] ?? orig.options[2]).trim(),
        (opts[3] ?? orig.options[3]).trim(),
      ] as [string, string, string, string],
    };
  });

  const translatedMeta =
    hasMeta && meta
      ? {
          topLeftTag: meta.topLeftTag
            ? (parsed.meta?.topLeftTag ?? meta.topLeftTag)
            : '',
          boardTitle: meta.boardTitle
            ? (parsed.meta?.boardTitle ?? meta.boardTitle)
            : '',
          examLabel: meta.examLabel ? (parsed.meta?.examLabel ?? meta.examLabel) : '',
          subjectName: meta.subjectName
            ? (parsed.meta?.subjectName ?? meta.subjectName)
            : '',
          syllabusLine: meta.syllabusLine
            ? (parsed.meta?.syllabusLine ?? meta.syllabusLine)
            : '',
          paperLine: meta.paperLine ? (parsed.meta?.paperLine ?? meta.paperLine) : '',
          durationText: meta.durationText
            ? (parsed.meta?.durationText ?? meta.durationText)
            : '',
          specialNote: meta.specialNote
            ? (parsed.meta?.specialNote ?? meta.specialNote)
            : '',
        }
      : undefined;

  return {
    questions: translatedQuestions,
    meta: translatedMeta,
  };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.post('/api/translate-questions', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error:
            'Translation service key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const body = req.body as TranslateRequestBody;
      const targetLang = body?.targetLang;
      if (targetLang !== 'bn' && targetLang !== 'en') {
        res.status(400).json({ error: 'targetLang must be "bn" or "en".' });
        return;
      }

      const inputQuestions = Array.isArray(body.questions) ? body.questions : [];
      const inputMeta = body.meta;

      // Batch up to 25 questions + meta in a single Gemini request to minimize API quota usage
      if (inputQuestions.length <= 25) {
        const result = await translatePaperBundle({
          questions: inputQuestions,
          meta: inputMeta,
          targetLang,
        });
        res.json({
          targetLang,
          questions: result.questions,
          meta: result.meta,
        });
        return;
      }

      const chunks: TranslateQuestionInput[][] = [];
      for (let i = 0; i < inputQuestions.length; i += 25) {
        chunks.push(inputQuestions.slice(i, i + 25));
      }

      const results = await Promise.all(
        chunks.map((chunk, idx) =>
          translatePaperBundle({
            questions: chunk,
            meta: idx === 0 ? inputMeta : undefined,
            targetLang,
          })
        )
      );

      res.json({
        targetLang,
        questions: results.flatMap((r) => r.questions),
        meta: results[0]?.meta,
      });
    } catch (err) {
      console.error('Translation error:', err);
      const errMsg =
        err instanceof Error ? err.message : 'Failed to translate questions.';
      if (errMsg.includes('PERMISSION_DENIED') || errMsg.includes('API_KEY_INVALID')) {
        res.status(403).json({
          error:
            'API key was rejected. Please verify your GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('429')) {
        res.status(429).json({
          error: 'Translation quota limit reached. Please wait a moment and try again.',
        });
        return;
      }
      res.status(500).json({ error: errMsg });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
