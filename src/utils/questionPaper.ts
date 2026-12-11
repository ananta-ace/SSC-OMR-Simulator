import { BENGALI_DIGITS, OmrLanguage, OptionIndex, toLocalizedNumber } from './omr';
import { findSscSubjectByCode } from './sscSubjects';

export interface BoardQuestion {
  number: number;
  stimulusPrompt?: string;
  stimulusBody?: string;
  stimulusImage?: string; // Data URL for stem figure/diagram
  stimulusImageHeight?: number; // Rendered height in px on 720px A4 page (default 105)
  question: string;
  statements?: string[]; // Roman numeral statements i., ii., iii.
  subQuestion?: string; // e.g. "নিচের কোনটি ঠিক?" / "Which of the following is correct?"
  options: [string, string, string, string];
  optionImages?: [string | null, string | null, string | null, string | null]; // Optional photo per option
  optionImageHeight?: number; // Rendered height in px on 720px A4 page (default 44)
}

export interface QuestionPaperMeta {
  topLeftTag: string;
  centerCode: string;
  yearCode: string;
  boardTitle: string; // Optional e.g. "চট্টগ্রাম বোর্ড"
  examLabel: string;
  sscSubjectCode?: string;
  subjectCodeDigits?: (number | null)[];
  subjectName: string;
  syllabusLine: string;
  paperLine: string;
  durationText: string;
  fullMarksText: string;
  specialNote: string;
}

export interface QuestionPaperState {
  meta: QuestionPaperMeta;
  questions: BoardQuestion[];
  shuffleSeed?: number;
}

export const STORAGE_KEY_SAVED_PAPER = 'ssc_omr_question_paper_v1';

export function applySscSubjectToMeta(
  meta: QuestionPaperMeta,
  subjectCode: string,
  lang: OmrLanguage
): QuestionPaperMeta {
  const subject = findSscSubjectByCode(subjectCode);
  if (!subject) {
    return { ...meta, sscSubjectCode: '' };
  }
  return {
    ...meta,
    sscSubjectCode: subject.code,
    subjectCodeDigits: [...subject.digits],
    subjectName: lang === 'bn' ? subject.nameBn : subject.nameEn,
    paperLine: lang === 'bn' ? subject.paperBn : subject.paperEn,
  };
}

export function createDefaultQuestionPaperMeta(lang: OmrLanguage): QuestionPaperMeta {
  if (lang === 'bn') {
    return {
      topLeftTag: 'ফুজি',
      centerCode: '৩৩৮',
      yearCode: '৫১৭১/২০২৬',
      boardTitle: '',
      examLabel: 'বহুনির্বাচনি অভীক্ষা',
      sscSubjectCode: '101',
      subjectCodeDigits: [1, 0, 1],
      subjectName: 'বাংলা',
      syllabusLine: '[২০২৬ সালের সিলেবাস অনুযায়ী]',
      paperLine: 'প্রথম পত্র',
      durationText: '২০ মিনিট',
      fullMarksText: '১৫',
      specialNote:
        'সরবরাহকৃত বহুনির্বাচনি অভীক্ষার উত্তরপত্রে প্রশ্নের ক্রমিক নম্বরের বিপরীতে প্রদত্ত বর্ণসম্বলিত বৃত্তসমূহ হতে সঠিক/সর্বোৎকৃষ্ট উত্তরের বৃত্তটি বল পয়েন্ট কলম দ্বারা সম্পূর্ণ ভরাট কর। প্রতিটি প্রশ্নের মান ১।',
    };
  }
  return {
    topLeftTag: 'FUJI',
    centerCode: '338',
    yearCode: '5171/2026',
    boardTitle: '',
    examLabel: 'Multiple Choice Examination',
    sscSubjectCode: '127',
    subjectCodeDigits: [1, 2, 7],
    subjectName: 'General Science',
    syllabusLine: '[According to 2026 Syllabus]',
    paperLine: '',
    durationText: '25 Minutes',
    fullMarksText: '25',
    specialNote:
      'Fill in the circle of the correct/best answer with a black ballpoint pen against the serial number of the question on the supplied Multiple Choice Answer Sheet. Each question carries 1 mark.',
  };
}

export function createEmptyQuestionPaper(lang: OmrLanguage = 'bn'): QuestionPaperState {
  return {
    meta: createDefaultQuestionPaperMeta(lang),
    questions: [],
  };
}

function parseLocalizedInt(raw: string): number {
  const ascii = raw.replace(/[০-৯]/g, (d) =>
    String(BENGALI_DIGITS.indexOf(d as (typeof BENGALI_DIGITS)[number]))
  );
  return parseInt(ascii, 10);
}

function mapOptionToken(token: string): OptionIndex | null {
  const t = token.trim().toUpperCase();
  if (t === 'ক' || t === 'A' || t === '1') return 0;
  if (t === 'খ' || t === 'B' || t === '2') return 1;
  if (t === 'গ' || t === 'C' || t === '3') return 2;
  if (t === 'ঘ' || t === 'D' || t === '4') return 3;
  return null;
}

export interface BulkParseResult {
  questions: BoardQuestion[];
  detectedAnswers: Record<number, OptionIndex>;
  warnings: string[];
}

/**
 * Parses bulk pasted MCQ questions in both Bangla and English board formats.
 * Supports:
 *  - Numbered questions: "১। ...", "1. ...", "1) ..."
 *  - Multi-line or inline options: "(ক) ... (খ) ...", "A) ...", "ক. ..."
 *  - Optional stimulus blocks before questions: "উদ্দীপকটি পড়ে...", "অনুচ্ছেদ:", "Passage:"
 *  - Roman numeral statements: "i. ...", "ii. ...", "iii. ..." + "নিচের কোনটি ঠিক?"
 *  - Optional answer markers: "উত্তর: গ", "Ans: B", or "* (গ) ..." / "(গ) ... *"
 *  - Pipe-delimited format: "Question | OptA | OptB | OptC | OptD | Ans(optional)"
 */
export function parseBulkQuestions(rawText: string): BulkParseResult {
  const warnings: string[] = [];
  const questions: BoardQuestion[] = [];
  const detectedAnswers: Record<number, OptionIndex> = {};

  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!normalized) {
    return { questions, detectedAnswers, warnings: ['Input text is empty.'] };
  }

  const lines = normalized.split('\n');

  // Check if user pasted pipe-separated format ("Q | A | B | C | D | Ans")
  const nonEmptyLines = lines.map((l) => l.trim()).filter(Boolean);
  const pipeLines = nonEmptyLines.filter((l) => l.split('|').length >= 5);
  if (pipeLines.length > 0 && pipeLines.length >= nonEmptyLines.length * 0.6) {
    pipeLines.forEach((line, idx) => {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length >= 5) {
        const qNumMatch = parts[0].match(/^([০-৯\d]+)\s*[।.)]\s*(.*)$/);
        const qNo = qNumMatch ? parseLocalizedInt(qNumMatch[1]) : idx + 1;
        const qText = qNumMatch ? qNumMatch[2] : parts[0];
        const finalNo = qNo >= 1 && qNo <= 50 ? qNo : idx + 1;
        questions.push({
          number: finalNo,
          question: qText,
          options: [parts[1], parts[2], parts[3], parts[4]],
        });
        if (parts[5]) {
          const ans = mapOptionToken(parts[5].replace(/[^কখগঘa-dA-D1-4]/g, ''));
          if (ans !== null) detectedAnswers[finalNo] = ans;
        }
      }
    });
    return {
      questions: questions.slice(0, 50),
      detectedAnswers,
      warnings,
    };
  }

  // Standard block / line-by-line parser
  const questionStartRe = /^([০-৯\d]{1,2})\s*(?:[।.)]|\.(?=\s))\s+(.+)$/;
  const stimulusHeaderRe =
    /^(?:উদ্দীপক(?:টি)?|নিচের\s+উদ্দীপক|নিচের\s+অনুচ্ছেদ|অনুচ্ছেদ|উপরের\s+তথ্য|নিচের\s+তথ্য|Passage|Stimulus|Context)\s*[:ঃ\-]?\s*(.*)$/i;
  const answerLineRe =
    /^(?:উত্তর|সঠিক\s*উত্তর|Ans(?:wer)?|Correct(?:\s*Answer)?)\s*[:ঃ\-=]\s*[\(\[]?([কখগঘa-dA-D1-4])[\)\].]?/i;
  const optionTokenGlobalRe =
    /(\*?)\s*(?:\(([কখগঘa-dA-D])\)|(?:^|\s)([কখগঘa-dA-D])\s*[.)])\s*/g;
  const romanStatementRe =
    /^(?:\(([ivxIVX]{1,4})\)|([ivxIVX]{1,4})\s*[.)])\s+(.+)$/;
  const subQuestionRe =
    /^(?:নিচের\s+কোনটি\s+(?:সঠিক|ঠিক)|কোনটি\s+(?:সঠিক|ঠিক)|Which\s+(?:one|of\s+the\s+following)\s+is\s+correct)/i;

  interface DraftQuestion {
    number: number;
    stimulusPrompt?: string;
    stimulusBody?: string;
    stemLines: string[];
    statements: string[];
    subQuestion?: string;
    options: (string | null)[];
    correctOption?: OptionIndex;
  }

  let current: DraftQuestion | null = null;
  let pendingStimulusPrompt = '';
  let pendingStimulusLines: string[] = [];
  let inStimulusMode = false;
  let lastOptionIdx: OptionIndex | null = null;

  const finalizeCurrent = () => {
    if (!current) return;
    const filledOpts = current.options.map((o) => (o ?? '').trim());
    const hasAtLeastTwoOpts = filledOpts.filter(Boolean).length >= 2;
    const qText = current.stemLines.join(' ').trim();

    if (qText && hasAtLeastTwoOpts) {
      const qObj: BoardQuestion = {
        number: current.number,
        question: qText,
        options: [
          filledOpts[0] || '—',
          filledOpts[1] || '—',
          filledOpts[2] || '—',
          filledOpts[3] || '—',
        ],
      };
      if (current.stimulusPrompt || current.stimulusBody) {
        if (current.stimulusPrompt) qObj.stimulusPrompt = current.stimulusPrompt;
        if (current.stimulusBody) qObj.stimulusBody = current.stimulusBody;
      }
      if (current.statements.length > 0) {
        qObj.statements = current.statements;
      }
      if (current.subQuestion) {
        qObj.subQuestion = current.subQuestion;
      }
      questions.push(qObj);
      if (current.correctOption !== undefined) {
        detectedAnswers[current.number] = current.correctOption;
      }
    } else if (qText) {
      warnings.push(
        `Question ${current.number} was skipped because fewer than 2 options were detected.`
      );
    }

    current = null;
    lastOptionIdx = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    if (!line) {
      if (inStimulusMode && pendingStimulusLines.length > 0) {
        inStimulusMode = false;
      }
      continue;
    }

    // Ignore decorative paper headers if user pasted whole page text
    if (/^(?:প্রশ্নপত্রে\s+কোনো\s+প্রকার|বিশেষ\s+দ্রষ্টব্য|\[পর\s+পৃষ্ঠা\s+দ্রষ্টব্য|সময়\s*[—\-]|পূর্ণমান\s*[—\-])/.test(line)) {
      continue;
    }

    // 1. Check for stimulus / passage header BEFORE a question
    const stimMatch = line.match(stimulusHeaderRe);
    if (stimMatch && !questionStartRe.test(line)) {
      finalizeCurrent();
      inStimulusMode = true;
      const lower = line.toLowerCase();
      if (
        lower.includes('পড়ে') ||
        lower.includes('আলোকে') ||
        lower.includes('প্রশ্নের উত্তর') ||
        lower.includes('read the') ||
        lower.includes('following')
      ) {
        pendingStimulusPrompt = line;
        pendingStimulusLines = [];
      } else {
        pendingStimulusPrompt = '';
        const bodyStart = stimMatch[1]?.trim();
        pendingStimulusLines = bodyStart ? [bodyStart] : [];
      }
      continue;
    }

    // 2. Check for question start ("১। ..." or "1. ...")
    const qMatch = line.match(questionStartRe);
    if (qMatch) {
      const parsedNum = parseLocalizedInt(qMatch[1]);
      // Guard against false match if number > 50 (e.g. a year like 1971. ...)
      if (parsedNum >= 1 && parsedNum <= 50) {
        finalizeCurrent();
        inStimulusMode = false;

        const stimBodyText = pendingStimulusLines.join(' ').trim();
        current = {
          number: parsedNum,
          stimulusPrompt: pendingStimulusPrompt || undefined,
          stimulusBody: stimBodyText || undefined,
          stemLines: [],
          statements: [],
          options: [null, null, null, null],
        };
        pendingStimulusPrompt = '';
        pendingStimulusLines = [];

        // Check if inline options exist on the same line as the question
        const rest = qMatch[2].trim();
        const optMatches = Array.from(rest.matchAll(optionTokenGlobalRe));
        if (optMatches.length > 0 && optMatches[0].index !== undefined) {
          const stemPart = rest.slice(0, optMatches[0].index).trim();
          if (stemPart) current.stemLines.push(stemPart);

          for (let mIdx = 0; mIdx < optMatches.length; mIdx++) {
            const m = optMatches[mIdx];
            const nextStart =
              mIdx + 1 < optMatches.length && optMatches[mIdx + 1].index !== undefined
                ? optMatches[mIdx + 1].index!
                : rest.length;
            const letter = (m[2] || m[3] || '').trim();
            const optIndex = mapOptionToken(letter);
            if (optIndex !== null) {
              let optText = rest.slice((m.index ?? 0) + m[0].length, nextStart).trim();
              const hasStar = m[1] === '*' || optText.endsWith('*');
              if (optText.endsWith('*')) {
                optText = optText.slice(0, -1).trim();
              }
              current.options[optIndex] = optText;
              lastOptionIdx = optIndex;
              if (hasStar) current.correctOption = optIndex;
            }
          }
        } else {
          current.stemLines.push(rest);
        }
        continue;
      }
    }

    // If we are accumulating a stimulus block before the next question
    if (inStimulusMode) {
      pendingStimulusLines.push(line);
      continue;
    }

    if (!current) {
      continue;
    }

    // 3. Check for Answer line ("উত্তর: গ" / "Ans: B")
    const ansMatch = line.match(answerLineRe);
    if (ansMatch) {
      const optIdx = mapOptionToken(ansMatch[1]);
      if (optIdx !== null) {
        current.correctOption = optIdx;
      }
      continue;
    }

    // 4. Check for options on this line (single or multiple per line, e.g., "(ক) 8 (খ) 16")
    const lineOptMatches = Array.from(line.matchAll(optionTokenGlobalRe));
    const startsWithOption =
      lineOptMatches.length > 0 &&
      (lineOptMatches[0].index ?? 99) <= 2 &&
      mapOptionToken(lineOptMatches[0][2] || lineOptMatches[0][3] || '') !== null;

    if (startsWithOption) {
      for (let mIdx = 0; mIdx < lineOptMatches.length; mIdx++) {
        const m = lineOptMatches[mIdx];
        const nextStart =
          mIdx + 1 < lineOptMatches.length && lineOptMatches[mIdx + 1].index !== undefined
            ? lineOptMatches[mIdx + 1].index!
            : line.length;
        const letter = (m[2] || m[3] || '').trim();
        const optIndex = mapOptionToken(letter);
        if (optIndex !== null) {
          let optText = line.slice((m.index ?? 0) + m[0].length, nextStart).trim();
          const hasStar = m[1] === '*' || optText.endsWith('*');
          if (optText.endsWith('*')) {
            optText = optText.slice(0, -1).trim();
          }
          current.options[optIndex] = optText;
          lastOptionIdx = optIndex;
          if (hasStar) current.correctOption = optIndex;
        }
      }
      continue;
    }

    // 5. Check for Roman numeral statement ("i. ...", "ii. ...", "iii. ...")
    const romanMatch = line.match(romanStatementRe);
    if (romanMatch && current.options.every((o) => o === null)) {
      const roman = (romanMatch[1] || romanMatch[2] || '').toLowerCase();
      if (['i', 'ii', 'iii', 'iv'].includes(roman)) {
        current.statements.push(romanMatch[3].trim());
        continue;
      }
    }

    // 6. Check for sub-question prompt ("নিচের কোনটি ঠিক?")
    if (subQuestionRe.test(line) && current.options.every((o) => o === null)) {
      current.subQuestion = line;
      continue;
    }

    // 7. Otherwise append as continuation of previous option or stem
    if (lastOptionIdx !== null && current.options[lastOptionIdx] !== null) {
      let cont = line;
      if (cont.endsWith('*')) {
        cont = cont.slice(0, -1).trim();
        current.correctOption = lastOptionIdx;
      }
      current.options[lastOptionIdx] = `${current.options[lastOptionIdx]} ${cont}`.trim();
    } else if (current.statements.length > 0 && !current.subQuestion) {
      const lastStmtIdx = current.statements.length - 1;
      current.statements[lastStmtIdx] = `${current.statements[lastStmtIdx]} ${line}`.trim();
    } else {
      current.stemLines.push(line);
    }
  }

  finalizeCurrent();

  // Re-number sequentially 1..N if duplicates/gaps aren't intentional, or keep valid sorted order
  questions.sort((a, b) => a.number - b.number);

  return {
    questions: questions.slice(0, 50),
    detectedAnswers,
    warnings,
  };
}

export function serializeQuestionsToEditableText(
  questions: BoardQuestion[],
  answers: Record<number, OptionIndex>,
  lang: OmrLanguage
): string {
  const letters = lang === 'bn' ? ['ক', 'খ', 'গ', 'ঘ'] : ['A', 'B', 'C', 'D'];
  const romanNums = ['i.', 'ii.', 'iii.', 'iv.'];

  return questions
    .map((q) => {
      const lines: string[] = [];
      if (q.stimulusPrompt) lines.push(q.stimulusPrompt);
      if (q.stimulusBody) {
        if (!q.stimulusPrompt) lines.push(lang === 'bn' ? 'উদ্দীপক:' : 'Passage:');
        lines.push(q.stimulusBody);
      }
      const qPrefix = lang === 'bn' ? `${toLocalizedNumber(q.number, 'bn')}।` : `${q.number}.`;
      lines.push(`${qPrefix} ${q.question}`);
      if (q.statements && q.statements.length > 0) {
        q.statements.forEach((st, idx) => {
          lines.push(`${romanNums[idx] ?? `${idx + 1}.`} ${st}`);
        });
      }
      if (q.subQuestion) {
        lines.push(q.subQuestion);
      }
      q.options.forEach((opt, idx) => {
        lines.push(`(${letters[idx]}) ${opt}`);
      });
      const ans = answers[q.number];
      if (ans !== undefined) {
        lines.push(`${lang === 'bn' ? 'উত্তর' : 'Ans'}: ${letters[ans]}`);
      }
      return lines.join('\n');
    })
    .join('\n\n');
}

export function getSampleBanglaBoardPaper(): {
  paper: QuestionPaperState;
  answers: Record<number, OptionIndex>;
  subjectCode: [number, number, number];
  setCode: OptionIndex;
} {
  const questions: BoardQuestion[] = [
    {
      number: 1,
      question: '১৯৭১ সালের ২৫ শে মে কোন কবির জন্মজয়ন্তী ছিল?',
      options: ['মাইকেল মধুসূদন দত্ত', 'রবীন্দ্রনাথ ঠাকুর', 'কাজী নজরুল ইসলাম', 'জীবনানন্দ দাশ'],
    },
    {
      number: 2,
      question: 'রানার কাঁধে কী নিয়ে ছুটে চলে?',
      options: ['জানা-অজানার বোঝা', 'টাকার বোঝা', 'চিঠি আর সংবাদপত্র', 'আবেগ-অনুভূতি'],
    },
    {
      number: 3,
      question: 'মমতাদি নিজেকে ‘বামুনদি’ ডাকতে নিষেধ করেছিল কেন?',
      options: ['আপন হয়ে ওঠার জন্য', 'আত্ম-অহমিকা প্রতিষ্ঠার জন্য', 'অতিশয় আবেগাপ্লুত হওয়ায়', 'আত্মমর্যাদাবোধ থেকে'],
    },
    {
      number: 4,
      stimulusPrompt: 'উদ্দীপকটি পড়ে ৪ ও ৫ নং প্রশ্নের উত্তর দাও :',
      stimulusBody:
        'বাঙালি হয়েও চুমকি বাংলাভাষাকে বিকৃত করে কথা বলে। বাংলার সাথে কখনো হিন্দি মেশায়, কখনো ইংরেজি। কোনো ধর্মীয় অনুরাগ নয়; নিছক মনগড়া আধুনিকতা আর আভিজাত্যবোধের ধারণা থেকে সে এ কাজ করে।',
      question: 'উদ্দীপকের চুমকির সাথে ‘বঙ্গবাণী’ কবিতায় কাদের সাদৃশ্য পাওয়া যায়?',
      options: [
        'মারফতভেদে জ্ঞানহীনদের',
        'দেশি ভাষায় অতৃপ্তদের',
        'হিন্দুর অক্ষর হিংসাকারীদের',
        'আরবি-ফারসির প্রতি অনুগতদের',
      ],
    },
    {
      number: 5,
      question: 'চুমকির মতো যারা, তাদের প্রতি ‘বঙ্গবাণী’ কবিতায় প্রকাশিত হয়েছে—',
      statements: ['মারফত জ্ঞানদান', 'ক্ষুব্ধ প্রতিক্রিয়া', 'দেশ ত্যাগের আহ্বান'],
      subQuestion: 'নিচের কোনটি ঠিক?',
      options: ['i ও ii', 'i ও iii', 'ii ও iii', 'i, ii ও iii'],
    },
    {
      number: 6,
      question: 'সবশেষে অসহায় সুভা আত্ম-সমর্পণ করেছে কার কাছে?',
      options: ['ধরণীর কাছে', 'গাভী দুটির কাছে', 'মায়ের কাছে', 'বাণী কণ্ঠের কাছে'],
    },
    {
      number: 7,
      question: 'সনেটের অষ্টকে কী থাকে?',
      options: ['স্মৃতিকাতরতা', 'অত্যুজ্জ্বল দেশপ্রেম', 'ভাবের পরিণতি', 'ভাবের প্রবর্তনা'],
    },
    {
      number: 8,
      question:
        '‘পুত্র তাঁহার হুমায়ুন বুঝি বাঁচে না এবার আর। চারিধারে তার ঘনায়ে আসিছে মরণ অন্ধকার’— চরণদ্বয়ের ভাব-বাস্তবতার ইঙ্গিত ব্যক্ত হয়েছে নিচের যে চরণে, তা হলো—',
      options: [
        'ঝড়ে কাঁপে যেন নীড়ের পাখিটি জড়ায়ে মায়ের ডানা।',
        'কৃষাণ ছেলেরা কালকে তাহার বাচ্ছা করেছে চুরি।',
        'আঁধারের সাথে বুঝিয়া তাহার ফুরায়ে এসেছে তেল।',
        'ফোঁটায় ফোঁটায় পাতা-চোঁয়া জল ঝরিছে তাহার সনে।',
      ],
    },
    {
      number: 9,
      question: 'বিশ্বসাহিত্যে কোনটি সর্বাপেক্ষা প্রাচীন?',
      options: ['উপন্যাস', 'নাটক', 'প্রবন্ধ', 'ছোটগল্প'],
    },
    {
      number: 10,
      question: 'নির্দিষ্ট ও ক্ষুদ্র পরিসরের বর্ণনাত্মক রচনাকে কী বলা হয়?',
      options: ['কাব্য', 'মহাকাব্য', 'কথিকা', 'চরমপত্র'],
    },
    {
      number: 11,
      question: 'মুক্তিযুদ্ধের সময়ে ‘জয়বাংলা’ স্লোগান কীসের প্রতীক?',
      options: ['ঐক্য ও সংহতির', 'সংগ্রাম ও গ্রহণের', 'ত্যাগের ও মহিমার', 'ক্ষমার ও বিদ্রোহের'],
    },
    {
      number: 12,
      question: '‘দেবতার গ্রাস’ কবিতাটি কার লেখা?',
      options: ['শামসুর রাহমানের', 'নির্মলেন্দু গুণের', 'বিষ্ণুদের', 'রবীন্দ্রনাথ ঠাকুরের'],
    },
    {
      number: 13,
      question: '‘মরণের কথা মনে করলে যুদ্ধ করা যায় না’—কুন্তি বুধাকে এ কথা বলেছে কেন?',
      options: ['পরিণতি বোঝাতে', 'অনুপ্রাণিত করতে', 'কান্না থামাতে', 'দেশপ্রেম জাগাতে'],
    },
    {
      number: 14,
      stimulusPrompt: 'উদ্দীপকটি পড় এবং ১৪ ও ১৫ নং প্রশ্নের উত্তর দাও :',
      stimulusBody:
        'আমানুর রশিদ অফিসের অফিস সহায়ক। সামান্য বেতনে তার সংসার চলে না। অফিসে উপরি উপার্জনের সুযোগ থাকলেও সে তা করে না। বরং অফিস শেষে দুটো বাসায় টিউশনি করে বাড়তি উপার্জন করে কোনরকমে চলে।',
      question: '‘শিক্ষা ও মনুষ্যত্ব’ প্রবন্ধের আলোকে আমানুর রশিদ হচ্ছেন—',
      options: [
        'জীবনে সোনাফলা মানুষ',
        'আলো-হাওয়ার স্বাদবঞ্চিত মানুষ',
        'ক্ষুৎ পিপাসায় কাতর মানুষ',
        'অর্থচিন্তার নিগড়ে বন্দি মানুষ',
      ],
    },
    {
      number: 15,
      question: '‘শিক্ষা ও মনুষ্যত্ব’ প্রবন্ধের আলোকে আমানুর রশিদের মাঝে প্রাধান্য পেয়েছে—',
      statements: ['ক্ষুৎ পিপাসার তৃপ্তি', 'আত্মার অমৃত', 'অর্থ লিপ্সা'],
      subQuestion: 'নিচের কোনটি ঠিক?',
      options: ['i ও ii', 'ii ও iii', 'i ও iii', 'i, ii ও iii'],
    },
  ];

  const answers: Record<number, OptionIndex> = {
    1: 2,
    2: 2,
    3: 0,
    4: 2,
    5: 2,
    6: 0,
    7: 3,
    8: 2,
    9: 1,
    10: 2,
    11: 0,
    12: 3,
    13: 1,
    14: 0,
    15: 0,
  };

  return {
    paper: {
      meta: createDefaultQuestionPaperMeta('bn'),
      questions,
    },
    answers,
    subjectCode: [1, 0, 1],
    setCode: 0,
  };
}

export function getSampleEnglishBoardPaper(): {
  paper: QuestionPaperState;
  answers: Record<number, OptionIndex>;
  subjectCode: [number, number, number];
  setCode: OptionIndex;
} {
  const questions: BoardQuestion[] = [
    {
      number: 1,
      question: 'What is the angle made by the line √3x + y - 5 = 0 with the positive x-axis?',
      options: ['30°', '60°', '120°', '150°'],
    },
    {
      number: 2,
      question: 'For subsets A, B and C of universal set U—',
      statements: [
        '(A ∪ B)\' = A\' ∩ B\'',
        '(A ∩ B)\' = A\' ∩ B\'',
        'A ∪ (B ∩ C) = (A ∪ B) ∩ (A ∪ C)',
      ],
      subQuestion: 'Which one of the following is correct?',
      options: ['i & ii', 'i & iii', 'ii & iii', 'i, ii & iii'],
    },
    {
      number: 3,
      question: 'If F(x) = px² + qx + r and p + q + r = 0, which is a factor of F(x)?',
      options: ['x - p', 'x - q', 'x - 2', 'x - 1'],
    },
    {
      number: 4,
      stimulusPrompt: 'Answer questions 4 and 5 based on the following information:',
      stimulusBody:
        'In right-angled triangle ABC (∠B = 90°), P and M are the midpoints of sides BC and AB respectively. Given BP = BM = 8 cm.',
      question: 'What is the sum of the squares of orthogonal projections of AP and AC on BC?',
      options: ['8', '16', '24', '32'],
    },
    {
      number: 5,
      question: 'What is the value of AP + CM in cm?',
      options: ['8√5', '16√5', '24√5', '32√5'],
    },
    {
      number: 6,
      question: 'A triangle can be constructed uniquely when given—',
      statements: [
        'Base, an angle adjacent to the base, and height',
        'Base, vertical angle, and sum of other two sides',
        'An angle adjacent to the base, height, and sum of other two sides',
      ],
      subQuestion: 'Which of the following is correct?',
      options: ['i & ii', 'i & iii', 'ii & iii', 'i, ii & iii'],
    },
    {
      number: 7,
      question:
        'What is the ratio of the volume of a right circular cone to a cylinder having the same base and height?',
      options: ['1 : 3', '3 : 1', '1 : 2', '1 : 1'],
    },
    {
      number: 8,
      question: 'For which point is the inequality 2x - 3y < 6 satisfied?',
      options: ['(2, 0)', '(3, 0)', '(5, 1)', '(1, -2)'],
    },
    {
      number: 9,
      question: 'If logₓ 4 + logₓ 16 = 6, what is the value of logₓ 8?',
      options: ['1', '2', '3', '6'],
    },
    {
      number: 10,
      question: 'What is the leading coefficient of 3(1 - 2x)(3x + 2)?',
      options: ['-18', '-6', '6', '18'],
    },
    {
      number: 11,
      stimulusPrompt: 'Answer questions 11 and 12 based on the equation below:',
      stimulusBody: 'Px² - 18x + 18 = 0 is a quadratic equation.',
      question: 'If the discriminant is 0, what is the value of P?',
      options: ['9/2', '2/9', '-2/9', '-9/2'],
    },
    {
      number: 12,
      question: 'If P = 4, what is the sum of the two roots of the equation?',
      options: ['9/2', '2/9', '-9/2', '-2/9'],
    },
  ];

  const answers: Record<number, OptionIndex> = {
    1: 2,
    2: 1,
    3: 3,
    4: 2,
    5: 1,
    6: 3,
    7: 0,
    8: 0,
    9: 2,
    10: 0,
    11: 0,
    12: 0,
  };

  return {
    paper: {
      meta: {
        ...createDefaultQuestionPaperMeta('en'),
        sscSubjectCode: '126',
        subjectCodeDigits: [1, 2, 6],
        subjectName: 'Higher Mathematics',
        syllabusLine: '[According to 2024 Syllabus]',
        paperLine: '',
        durationText: '25 Minutes',
        fullMarksText: '12',
      },
      questions,
    },
    answers,
    subjectCode: [1, 2, 6],
    setCode: 3,
  };
}

/**
 * Resizes and compresses a user-selected or pasted diagram/figure image into a sharp Data URL
 * suitable for 3x A4 question paper rendering and localStorage persistence.
 */
export function compressStemImageFile(
  file: Blob,
  maxW = 640,
  maxH = 480
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        reject(new Error('Empty image data.'));
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        let targetW = img.naturalWidth || 320;
        let targetH = img.naturalHeight || 200;

        if (targetW > maxW || targetH > maxH) {
          const scale = Math.min(maxW / targetW, maxH / targetH);
          targetW = Math.max(1, Math.round(targetW * scale));
          targetH = Math.max(1, Math.round(targetH * scale));
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }

        // White background ensures transparent PNG diagrams blend cleanly on board paper
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const pngUrl = canvas.toDataURL('image/png');
        if (pngUrl.length <= 160_000) {
          resolve(pngUrl);
          return;
        }
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export interface GeneratedQuestionSet {
  setCode: OptionIndex;
  questions: BoardQuestion[];
  answers: Record<number, OptionIndex>;
  originMap: Record<number, number>;
}

export type FourSetBundle = Record<OptionIndex, GeneratedQuestionSet>;

function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function extractPromptQuestionNumbers(prompt: string): number[] {
  const ascii = prompt.replace(/[০-৯]/g, (d) =>
    String(BENGALI_DIGITS.indexOf(d as (typeof BENGALI_DIGITS)[number]))
  );
  const matches = ascii.match(/\d+/g);
  if (!matches) return [];
  return matches.map((m) => parseInt(m, 10)).filter((n) => n >= 1 && n <= 50);
}

function rewriteStimulusPromptNumbers(
  prompt: string,
  numberMap: Map<number, number>,
  lang: OmrLanguage
): string {
  if (!prompt || numberMap.size === 0) return prompt;
  return prompt.replace(/[০-৯\d]+/g, (token) => {
    const ascii = token.replace(/[০-৯]/g, (d) =>
      String(BENGALI_DIGITS.indexOf(d as (typeof BENGALI_DIGITS)[number]))
    );
    const num = parseInt(ascii, 10);
    const mapped = numberMap.get(num);
    if (mapped === undefined) return token;
    return toLocalizedNumber(mapped, lang);
  });
}

/**
 * Generates 4 distinct exam sets (0: ক/A, 1: খ/B, 2: গ/C, 3: ঘ/D) from the base questions & answers.
 * Passage-linked questions (e.g. উদ্দীপক covering 2+ consecutive items) stay grouped together and
 * automatically update their question-number references and synced OMR answer key.
 */
export function generateFourQuestionSets(
  baseQuestions: BoardQuestion[],
  baseAnswers: Record<number, OptionIndex>,
  lang: OmrLanguage,
  seed = 104729
): FourSetBundle {
  const baseOriginMap: Record<number, number> = {};
  baseQuestions.forEach((q) => {
    baseOriginMap[q.number] = q.number;
  });

  const set0: GeneratedQuestionSet = {
    setCode: 0,
    questions: baseQuestions,
    answers: { ...baseAnswers },
    originMap: baseOriginMap,
  };

  if (baseQuestions.length <= 1) {
    return {
      0: set0,
      1: { setCode: 1, questions: baseQuestions, answers: { ...baseAnswers }, originMap: { ...baseOriginMap } },
      2: { setCode: 2, questions: baseQuestions, answers: { ...baseAnswers }, originMap: { ...baseOriginMap } },
      3: { setCode: 3, questions: baseQuestions, answers: { ...baseAnswers }, originMap: { ...baseOriginMap } },
    };
  }

  // Partition into atomic question units (grouping multi-question passages together)
  const units: BoardQuestion[][] = [];
  let i = 0;
  while (i < baseQuestions.length) {
    const q = baseQuestions[i];
    const group: BoardQuestion[] = [q];
    if (q.stimulusPrompt) {
      const mentioned = extractPromptQuestionNumbers(q.stimulusPrompt);
      const maxMention = mentioned.length > 1 ? Math.max(...mentioned) : q.number;
      let j = i + 1;
      while (
        j < baseQuestions.length &&
        baseQuestions[j].number <= maxMention &&
        !baseQuestions[j].stimulusPrompt &&
        !baseQuestions[j].stimulusBody &&
        !baseQuestions[j].stimulusImage
      ) {
        group.push(baseQuestions[j]);
        j++;
      }
      i = j;
    } else {
      i++;
    }
    units.push(group);
  }

  const seenSignatures = new Set<string>([
    units.map((u) => u[0].number).join(','),
  ]);

  const makeShuffledSet = (setIdx: OptionIndex): GeneratedQuestionSet => {
    let bestUnits = [...units];
    for (let attempt = 0; attempt < 12; attempt++) {
      const candidate = [...units];
      const rand = seededRandom(seed + setIdx * 7919 + attempt * 997);
      for (let k = candidate.length - 1; k > 0; k--) {
        const swapIdx = Math.floor(rand() * (k + 1));
        const tmp = candidate[k];
        candidate[k] = candidate[swapIdx];
        candidate[swapIdx] = tmp;
      }
      const sig = candidate.map((u) => u[0].number).join(',');
      bestUnits = candidate;
      if (!seenSignatures.has(sig) || units.length <= 2) {
        seenSignatures.add(sig);
        break;
      }
    }

    const newQuestions: BoardQuestion[] = [];
    const newAnswers: Record<number, OptionIndex> = {};
    const originMap: Record<number, number> = {};
    let nextQNo = 1;

    for (const unit of bestUnits) {
      const unitNumMap = new Map<number, number>();
      const startNo = nextQNo;
      unit.forEach((origQ, idxInUnit) => {
        unitNumMap.set(origQ.number, startNo + idxInUnit);
      });

      unit.forEach((origQ, idxInUnit) => {
        const assignedNo = startNo + idxInUnit;
        originMap[assignedNo] = origQ.number;
        const cloned: BoardQuestion = {
          ...origQ,
          number: assignedNo,
          options: [...origQ.options] as [string, string, string, string],
          optionImages: origQ.optionImages
            ? ([...origQ.optionImages] as [
                string | null,
                string | null,
                string | null,
                string | null
              ])
            : undefined,
          statements: origQ.statements ? [...origQ.statements] : undefined,
        };
        if (cloned.stimulusPrompt) {
          cloned.stimulusPrompt = rewriteStimulusPromptNumbers(
            cloned.stimulusPrompt,
            unitNumMap,
            lang
          );
        }
        newQuestions.push(cloned);
        if (baseAnswers[origQ.number] !== undefined) {
          newAnswers[assignedNo] = baseAnswers[origQ.number];
        }
      });

      nextQNo += unit.length;
    }

    return {
      setCode: setIdx,
      questions: newQuestions,
      answers: newAnswers,
      originMap,
    };
  };

  return {
    0: set0,
    1: makeShuffledSet(1),
    2: makeShuffledSet(2),
    3: makeShuffledSet(3),
  };
}
