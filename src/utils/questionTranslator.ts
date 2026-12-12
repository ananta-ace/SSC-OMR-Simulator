import { OmrLanguage } from './omr';
import {
  BoardQuestion,
  QuestionPaperMeta,
  applySscSubjectToMeta,
} from './questionPaper';

const BENGALI_CHAR_RE = /[\u0980-\u09FF]/g;
const LATIN_CHAR_RE = /[A-Za-z]/g;

/**
 * Detects whether a set of questions is predominantly written in Bangla or English.
 */
export function detectQuestionsLanguage(
  questions: BoardQuestion[],
  meta?: QuestionPaperMeta
): OmrLanguage | null {
  const sampleParts: string[] = [];
  for (const q of questions.slice(0, 12)) {
    if (q.stimulusPrompt) sampleParts.push(q.stimulusPrompt);
    if (q.stimulusBody) sampleParts.push(q.stimulusBody);
    sampleParts.push(q.question);
    if (q.subQuestion) sampleParts.push(q.subQuestion);
    sampleParts.push(...q.options);
  }
  if (sampleParts.length === 0 && meta) {
    sampleParts.push(meta.examLabel, meta.subjectName, meta.specialNote);
  }

  const combined = sampleParts.join(' ');
  const bnMatches = combined.match(BENGALI_CHAR_RE)?.length ?? 0;
  const enMatches = combined.match(LATIN_CHAR_RE)?.length ?? 0;

  if (bnMatches === 0 && enMatches === 0) return null;
  // Require meaningful signal so math equations like "x + y" inside Bangla don't misclassify
  return bnMatches >= enMatches * 0.35 ? 'bn' : 'en';
}

export interface TranslatePaperResponse {
  targetLang: OmrLanguage;
  questions: BoardQuestion[];
  meta?: Partial<QuestionPaperMeta>;
}

export async function translatePaperViaApi(params: {
  targetLang: OmrLanguage;
  questions: BoardQuestion[];
  meta?: QuestionPaperMeta;
}): Promise<TranslatePaperResponse> {
  const { targetLang, questions, meta } = params;

  const sanitizedQuestions = questions.map(
    ({
      stimulusImage: _img,
      stimulusImageHeight: _imgH,
      optionImages: _optImgs,
      optionImageHeight: _optImgH,
      ...rest
    }) => rest
  );

  const res = await fetch('/api/translate-questions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      targetLang,
      questions: sanitizedQuestions,
      meta: meta
        ? {
            topLeftTag: meta.topLeftTag,
            boardTitle: meta.boardTitle,
            examLabel: meta.examLabel,
            subjectName: meta.subjectName,
            syllabusLine: meta.syllabusLine,
            paperLine: meta.paperLine,
            durationText: meta.durationText,
            specialNote: meta.specialNote,
          }
        : undefined,
    }),
  });

  if (res.status === 404 || res.status === 405) {
    throw new Error(
      'Auto-translation server is unavailable on static web hosting. Exams, OMR bubbles, and scoring work normally.'
    );
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? ((await res.json().catch(() => ({}))) as {
        error?: string;
        targetLang?: OmrLanguage;
        questions?: BoardQuestion[];
        meta?: Partial<QuestionPaperMeta>;
      })
    : {};

  if (!res.ok) {
    throw new Error(data.error || `Translation failed (HTTP ${res.status})`);
  }

  let mergedMeta: Partial<QuestionPaperMeta> | undefined = data.meta;
  if (meta && mergedMeta) {
    const baseMerged: QuestionPaperMeta = {
      ...meta,
      ...mergedMeta,
    };
    mergedMeta = meta.sscSubjectCode
      ? applySscSubjectToMeta(baseMerged, meta.sscSubjectCode, targetLang)
      : baseMerged;
  }

  const rawTranslated = Array.isArray(data.questions) ? data.questions : questions;
  const questionsWithImages = rawTranslated.map((tq, idx) => {
    const orig = questions.find((oq) => oq.number === tq.number) ?? questions[idx];
    if (!orig) return tq;
    const nextQ: BoardQuestion = { ...tq };
    if (orig.stimulusImage) {
      nextQ.stimulusImage = orig.stimulusImage;
      nextQ.stimulusImageHeight = orig.stimulusImageHeight;
    }
    if (orig.optionImages) {
      nextQ.optionImages = [...orig.optionImages] as [
        string | null,
        string | null,
        string | null,
        string | null
      ];
      nextQ.optionImageHeight = orig.optionImageHeight;
    }
    return nextQ;
  });

  return {
    targetLang,
    questions: questionsWithImages,
    meta: mergedMeta,
  };
}
