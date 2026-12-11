import type { QuestionPaperState } from './questionPaper';

export type OptionIndex = 0 | 1 | 2 | 3; // 0: ক/A, 1: খ/B, 2: গ/C, 3: ঘ/D
export type OmrLanguage = 'bn' | 'en';

export const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;
export const BENGALI_OPTION_LETTERS = ['ক', 'খ', 'গ', 'ঘ'] as const;
export const LATIN_OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export function getOptionLetters(lang: OmrLanguage): readonly [string, string, string, string] {
  return lang === 'bn' ? BENGALI_OPTION_LETTERS : LATIN_OPTION_LETTERS;
}

export type AppMode = 'setter' | 'student' | 'result';

export interface OmrMetadataState {
  yearTail: [string, string]; // stored as ASCII '0'-'9', rendered localized
  roll: (number | null)[]; // 6 digits
  registration: (number | null)[]; // 10 digits
  setCode: OptionIndex | null; // 0..3
  subjectCode: (number | null)[]; // 3 digits (col 0: 0..3, col 1..2: 0..9)
  invigilatorSign: string;
}

export interface ExamKeyConfig {
  id: string;
  examTitle: string;
  setterName: string;
  expectedSetCode: OptionIndex | null;
  expectedSubjectCode: (number | null)[];
  answers: Record<number, OptionIndex>; // 1..50
  negativeMark: number; // 0 or 0.25
  durationMinutes: number; // 0 = no timer
  lockPin: string; // optional PIN to reopen setter mode on same device
  lang?: OmrLanguage;
  createdAt: number;
}

export interface QuestionEval {
  questionNo: number;
  correctOption: OptionIndex;
  studentOption: OptionIndex | null;
  status: 'correct' | 'wrong' | 'unanswered';
}

export interface EvaluationResult {
  totalActive: number;
  answeredCount: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  rawScore: number;
  netScore: number;
  percentage: number;
  grade: string;
  gpa: string;
  setCodeWarning: string | null;
  isExpelled: boolean;
  expelledReason: 'missing_set_code' | 'tab_switch' | null;
  details: QuestionEval[];
  extraBubbled: number[];
}

export function toBengaliNumber(num: number | string): string {
  return String(num)
    .split('')
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 48 && code <= 57) {
        return BENGALI_DIGITS[code - 48];
      }
      return ch;
    })
    .join('');
}

export function toLocalizedNumber(num: number | string, lang: OmrLanguage): string {
  return lang === 'bn' ? toBengaliNumber(num) : String(num);
}

export function normalizeDigitInput(val: string): string {
  const last = val.slice(-1);
  const bnIdx = BENGALI_DIGITS.indexOf(last as (typeof BENGALI_DIGITS)[number]);
  if (bnIdx >= 0) return String(bnIdx);
  if (/^[0-9]$/.test(last)) return last;
  return '';
}

export function createEmptyMetadata(): OmrMetadataState {
  return {
    yearTail: ['', ''],
    roll: Array(6).fill(null),
    registration: Array(10).fill(null),
    setCode: null,
    subjectCode: Array(3).fill(null),
    invigilatorSign: '',
  };
}

export function createEmptyKeyConfig(): ExamKeyConfig {
  return {
    id: Math.random().toString(36).slice(2, 10),
    examTitle: '',
    setterName: '',
    expectedSetCode: null,
    expectedSubjectCode: Array(3).fill(null),
    answers: {},
    negativeMark: 0,
    durationMinutes: 0,
    lockPin: '',
    lang: 'bn',
    createdAt: Date.now(),
  };
}

export function evaluateOmr(
  keyConfig: ExamKeyConfig,
  studentAnswers: Record<number, OptionIndex>,
  studentMeta: OmrMetadataState,
  lang: OmrLanguage = 'bn',
  options?: { expelledReason?: 'tab_switch' | null }
): EvaluationResult {
  const letters = getOptionLetters(lang);
  const activeQuestions = Object.keys(keyConfig.answers)
    .map(Number)
    .filter((n) => n >= 1 && n <= 50)
    .sort((a, b) => a - b);

  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;
  const details: QuestionEval[] = [];

  for (const q of activeQuestions) {
    const correctOption = keyConfig.answers[q];
    const studentOption = studentAnswers[q] ?? null;
    let status: QuestionEval['status'] = 'unanswered';

    if (studentOption === null) {
      unansweredCount += 1;
    } else if (studentOption === correctOption) {
      status = 'correct';
      correctCount += 1;
    } else {
      status = 'wrong';
      wrongCount += 1;
    }

    details.push({
      questionNo: q,
      correctOption,
      studentOption,
      status,
    });
  }

  const extraBubbled = Object.keys(studentAnswers)
    .map(Number)
    .filter((n) => keyConfig.answers[n] === undefined)
    .sort((a, b) => a - b);

  const totalActive = activeQuestions.length;
  const answeredCount = correctCount + wrongCount;
  const rawScore = correctCount;
  const penalty = wrongCount * (keyConfig.negativeMark || 0);
  const netScore = Math.round((rawScore - penalty) * 100) / 100;
  const percentage = totalActive > 0 ? Math.max(0, Math.round((netScore / totalActive) * 1000) / 10) : 0;

  let grade = 'F';
  let gpa = '0.00';
  if (percentage >= 80) {
    grade = 'A+';
    gpa = '5.00';
  } else if (percentage >= 70) {
    grade = 'A';
    gpa = '4.00';
  } else if (percentage >= 60) {
    grade = 'A-';
    gpa = '3.50';
  } else if (percentage >= 50) {
    grade = 'B';
    gpa = '3.00';
  } else if (percentage >= 40) {
    grade = 'C';
    gpa = '2.00';
  } else if (percentage >= 33) {
    grade = 'D';
    gpa = '1.00';
  }

  let setCodeWarning: string | null = null;
  let isExpelled = false;
  let expelledReason: EvaluationResult['expelledReason'] = null;

  if (options?.expelledReason === 'tab_switch') {
    isExpelled = true;
    expelledReason = 'tab_switch';
    setCodeWarning =
      lang === 'bn'
        ? 'বহিষ্কৃত (Expelled): পরীক্ষা চলাকালীন ট্যাব/উইন্ডো পরিবর্তন করায় আপনার পরীক্ষা বাতিল করা হয়েছে।'
        : 'EXPELLED: Your exam was terminated and cancelled because you left the locked exam tab.';
  } else if (studentMeta.setCode === null) {
    isExpelled = true;
    expelledReason = 'missing_set_code';
    setCodeWarning =
      lang === 'bn'
        ? 'বহিষ্কৃত (Expelled): সেট কোড বৃত্ত ভরাট না করায় নিয়ম ৫ অনুযায়ী আপনার পরীক্ষা বাতিল/বহিষ্কৃত হয়েছে।'
        : 'EXPELLED: Your exam was cancelled/expelled because you did not fill in the Set Code bubble on the OMR sheet.';
  } else if (
    keyConfig.expectedSetCode !== null &&
    studentMeta.setCode !== keyConfig.expectedSetCode
  ) {
    setCodeWarning =
      lang === 'bn'
        ? `সেট কোড অমিল: উত্তরপত্রে "${letters[studentMeta.setCode]}" কিন্তু মূল সেট "${letters[keyConfig.expectedSetCode]}"।`
        : `Set Code mismatch: Marked "${letters[studentMeta.setCode]}" but expected Set "${letters[keyConfig.expectedSetCode]}".`;
  }

  return {
    totalActive,
    answeredCount,
    correctCount,
    wrongCount,
    unansweredCount,
    rawScore: isExpelled ? 0 : rawScore,
    netScore: isExpelled ? 0 : netScore,
    percentage: isExpelled ? 0 : percentage,
    grade: isExpelled ? 'EXPELLED' : grade,
    gpa: isExpelled ? '0.00' : gpa,
    setCodeWarning,
    isExpelled,
    expelledReason,
    details,
    extraBubbled,
  };
}

/**
 * Parses quick text input like:
 * "ক খ গ ঘ ..." or "A B C D ..." or "1:ক, 2:খ, 3:গ" or "1.A 2.B"
 */
export function parseQuickAnswerText(input: string): Record<number, OptionIndex> {
  const result: Record<number, OptionIndex> = {};
  const mapChar = (ch: string): OptionIndex | null => {
    const norm = ch.trim().toUpperCase();
    if (norm === 'ক' || norm === 'A' || norm === '1') return 0;
    if (norm === 'খ' || norm === 'B' || norm === '2') return 1;
    if (norm === 'গ' || norm === 'C' || norm === '3') return 2;
    if (norm === 'ঘ' || norm === 'D' || norm === '4') return 3;
    return null;
  };

  const numberedRegex = /([০-৯\d]+)\s*[:.)\-=]\s*([কখগঘabcdABCD])/g;
  const numberedMatches = Array.from(input.matchAll(numberedRegex));
  if (numberedMatches.length > 0) {
    for (const m of numberedMatches) {
      const engNumStr = m[1].replace(/[০-৯]/g, (d) =>
        String(BENGALI_DIGITS.indexOf(d as (typeof BENGALI_DIGITS)[number]))
      );
      const qNo = parseInt(engNumStr, 10);
      const opt = mapChar(m[2]);
      if (qNo >= 1 && qNo <= 50 && opt !== null) {
        result[qNo] = opt;
      }
    }
    return result;
  }

  const letters = input.match(/[কখগঘabcdABCD]/g) || [];
  letters.slice(0, 50).forEach((ch, idx) => {
    const opt = mapChar(ch);
    if (opt !== null) {
      result[idx + 1] = opt;
    }
  });

  return result;
}

/**
 * Compact UTF-8 safe Base64 URL encoding for sharing an answer key (+ optional question paper) link
 */
export function encodeKeyConfigToShareParam(
  config: ExamKeyConfig,
  questionPaper?: QuestionPaperState
): string {
  let ansStr = '';
  for (let i = 1; i <= 50; i++) {
    const v = config.answers[i];
    ansStr += v === undefined ? '-' : String(v);
  }
  const compact: Record<string, unknown> = {
    i: config.id,
    t: config.examTitle,
    s: config.setterName,
    e: config.expectedSetCode,
    c: config.expectedSubjectCode,
    a: ansStr,
    n: config.negativeMark,
    d: config.durationMinutes,
    p: config.lockPin,
    l: config.lang ?? 'bn',
    ts: config.createdAt,
  };
  if (questionPaper && questionPaper.questions.length > 0) {
    compact.qp = questionPaper;
  }
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface DecodedSharePayload {
  keyConfig: ExamKeyConfig;
  questionPaper?: QuestionPaperState;
}

export function decodeSharePayloadFromParam(encoded: string): DecodedSharePayload | null {
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
    const binary = atob(base64 + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const compact = JSON.parse(json);

    const answers: Record<number, OptionIndex> = {};
    if (typeof compact.a === 'string') {
      for (let i = 0; i < Math.min(50, compact.a.length); i++) {
        const ch = compact.a[i];
        if (ch === '0' || ch === '1' || ch === '2' || ch === '3') {
          answers[i + 1] = Number(ch) as OptionIndex;
        }
      }
    }

    const keyConfig: ExamKeyConfig = {
      id: typeof compact.i === 'string' ? compact.i : 'shared',
      examTitle: typeof compact.t === 'string' ? compact.t : '',
      setterName: typeof compact.s === 'string' ? compact.s : '',
      expectedSetCode:
        compact.e === 0 || compact.e === 1 || compact.e === 2 || compact.e === 3
          ? compact.e
          : null,
      expectedSubjectCode: Array.isArray(compact.c)
        ? compact.c.slice(0, 3).map((x: unknown) => (typeof x === 'number' ? x : null))
        : [null, null, null],
      answers,
      negativeMark: typeof compact.n === 'number' ? compact.n : 0,
      durationMinutes: typeof compact.d === 'number' ? compact.d : 0,
      lockPin: typeof compact.p === 'string' ? compact.p : '',
      lang: compact.l === 'en' ? 'en' : 'bn',
      createdAt: typeof compact.ts === 'number' ? compact.ts : Date.now(),
    };

    const questionPaper =
      compact.qp &&
      typeof compact.qp === 'object' &&
      Array.isArray(compact.qp.questions) &&
      compact.qp.questions.length > 0
        ? (compact.qp as QuestionPaperState)
        : undefined;

    return { keyConfig, questionPaper };
  } catch {
    return null;
  }
}

export function decodeKeyConfigFromShareParam(encoded: string): ExamKeyConfig | null {
  return decodeSharePayloadFromParam(encoded)?.keyConfig ?? null;
}

export const STORAGE_KEY_SAVED_CONFIG = 'ssc_omr_active_key_v1';
export const STORAGE_KEY_SAVED_LANG = 'ssc_omr_lang_v1';
