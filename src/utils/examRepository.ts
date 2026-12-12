import {
  DocumentData,
  DocumentReference,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ADMIN_EMAIL, OperationType, auth, db, handleFirestoreError } from '../firebase';
import {
  ExamKeyConfig,
  OmrLanguage,
  OptionIndex,
  createEmptyKeyConfig,
} from './omr';
import {
  BoardQuestion,
  QuestionPaperMeta,
  QuestionPaperState,
  createDefaultQuestionPaperMeta,
} from './questionPaper';

export interface ExamFileSummary {
  id: string;
  fileName: string;
  examTitle: string;
  subjectCode: string;
  subjectName: string;
  lang: OmrLanguage;
  questionCount: number;
  durationMinutes: number;
  negativeMark: number;
  expectedSetCode: OptionIndex | null;
  expectedSubjectCode: (number | null)[];
  setterName: string;
  isPublished: boolean;
  shuffleSeed: number;
  paperMeta: QuestionPaperMeta;
  ownerUid: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LoadedExamFile {
  summary: ExamFileSummary;
  keyConfig: ExamKeyConfig;
  questionPaper: QuestionPaperState;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) {
    return val.toMillis();
  }
  if (val && typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function sanitizePaperMetaForFirestore(
  meta: QuestionPaperMeta,
  lang: OmrLanguage
): Record<string, unknown> {
  const defaults = createDefaultQuestionPaperMeta(lang);
  const digits =
    Array.isArray(meta.subjectCodeDigits) && meta.subjectCodeDigits.length === 3
      ? meta.subjectCodeDigits.map((d) =>
          typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 9 ? d : null
        )
      : [null, null, null];

  const clean: Record<string, unknown> = {
    boardTitle: (meta.boardTitle || defaults.boardTitle).slice(0, 200),
    examLabel: (meta.examLabel || defaults.examLabel).slice(0, 200),
    subjectName: (meta.subjectName || defaults.subjectName).slice(0, 200),
    topLeftTag: (meta.topLeftTag ?? '').slice(0, 120),
    syllabusLine: (meta.syllabusLine ?? '').slice(0, 200),
    paperLine: (meta.paperLine ?? '').slice(0, 200),
    durationText: (meta.durationText ?? '').slice(0, 100),
    fullMarksText: (meta.fullMarksText ?? '').slice(0, 100),
    specialNote: (meta.specialNote ?? '').slice(0, 300),
    subjectCodeDigits: digits,
  };

  if (meta.sscSubjectCode && meta.sscSubjectCode.trim()) {
    clean.sscSubjectCode = meta.sscSubjectCode.trim().slice(0, 16);
  }
  return clean;
}

function sanitizeQuestionForFirestore(params: {
  examId: string;
  q: BoardQuestion;
  correctOption: OptionIndex | null;
  ownerUid: string;
}): Record<string, unknown> {
  const { examId, q, correctOption, ownerUid } = params;
  const payload: Record<string, unknown> = {
    examId,
    number: Math.max(1, Math.min(50, Math.round(q.number))),
    question: (q.question ?? '').slice(0, 3000),
    options: [
      (q.options[0] ?? '').slice(0, 1000),
      (q.options[1] ?? '').slice(0, 1000),
      (q.options[2] ?? '').slice(0, 1000),
      (q.options[3] ?? '').slice(0, 1000),
    ],
    correctOption:
      correctOption !== null && correctOption >= 0 && correctOption <= 3
        ? correctOption
        : null,
    ownerUid,
  };

  if (q.stimulusPrompt && q.stimulusPrompt.trim()) {
    payload.stimulusPrompt = q.stimulusPrompt.trim().slice(0, 500);
  }
  if (q.stimulusBody && q.stimulusBody.trim()) {
    payload.stimulusBody = q.stimulusBody.trim().slice(0, 4000);
  }
  if (q.stimulusImage && q.stimulusImage.length <= 350000) {
    payload.stimulusImage = q.stimulusImage;
    const h = q.stimulusImageHeight ?? 105;
    payload.stimulusImageHeight = Math.max(20, Math.min(350, Math.round(h)));
  }
  if (Array.isArray(q.statements) && q.statements.length > 0) {
    const cleanStmts = q.statements
      .slice(0, 4)
      .map((s) => (s ?? '').slice(0, 500));
    payload.statements = cleanStmts;
  }
  if (q.subQuestion && q.subQuestion.trim()) {
    payload.subQuestion = q.subQuestion.trim().slice(0, 500);
  }
  if (Array.isArray(q.optionImages) && q.optionImages.some(Boolean)) {
    const imgs = [0, 1, 2, 3].map((idx) => {
      const val = q.optionImages?.[idx];
      return typeof val === 'string' && val.length <= 180000 ? val : null;
    });
    payload.optionImages = imgs;
    const h = q.optionImageHeight ?? 44;
    payload.optionImageHeight = Math.max(20, Math.min(200, Math.round(h)));
  }

  return payload;
}

function mapDocToExamSummary(
  docId: string,
  data: Record<string, unknown>
): ExamFileSummary {
  const lang: OmrLanguage = data.lang === 'en' ? 'en' : 'bn';
  const rawMeta = (data.paperMeta as Partial<QuestionPaperMeta>) ?? {};
  const defaults = createDefaultQuestionPaperMeta(lang);

  const expectedSubjectCode = Array.isArray(data.expectedSubjectCode)
    ? [0, 1, 2].map((i) => {
        const v = (data.expectedSubjectCode as unknown[])[i];
        return typeof v === 'number' ? v : null;
      })
    : [null, null, null];

  return {
    id: docId,
    fileName: typeof data.fileName === 'string' ? data.fileName : 'Untitled Exam',
    examTitle: typeof data.examTitle === 'string' ? data.examTitle : '',
    subjectCode: typeof data.subjectCode === 'string' ? data.subjectCode : '',
    subjectName: typeof data.subjectName === 'string' ? data.subjectName : '',
    lang,
    questionCount: typeof data.questionCount === 'number' ? data.questionCount : 0,
    durationMinutes: typeof data.durationMinutes === 'number' ? data.durationMinutes : 0,
    negativeMark: typeof data.negativeMark === 'number' ? data.negativeMark : 0,
    expectedSetCode:
      typeof data.expectedSetCode === 'number'
        ? (data.expectedSetCode as OptionIndex)
        : null,
    expectedSubjectCode,
    setterName: typeof data.setterName === 'string' ? data.setterName : '',
    isPublished: Boolean(data.isPublished),
    shuffleSeed: typeof data.shuffleSeed === 'number' ? data.shuffleSeed : 104729,
    paperMeta: {
      ...defaults,
      ...rawMeta,
    },
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export async function fetchPublishedExamFiles(): Promise<ExamFileSummary[]> {
  const path = 'exams';
  try {
    const q = query(
      collection(db, path),
      where('isPublished', '==', true),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapDocToExamSummary(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllAdminExamFiles(): Promise<ExamFileSummary[]> {
  const path = 'exams';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapDocToExamSummary(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadExamFileWithQuestions(
  summary: ExamFileSummary
): Promise<LoadedExamFile> {
  const path = `exams/${summary.id}/questions`;
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);

    const questions: BoardQuestion[] = [];
    const answers: Record<number, OptionIndex> = {};

    const sortedDocs = [...snap.docs].sort((a, b) => {
      const na = Number((a.data().number as number) ?? 0);
      const nb = Number((b.data().number as number) ?? 0);
      return na - nb;
    });

    for (const d of sortedDocs) {
      const raw = d.data() as Record<string, unknown>;
      const num = Number(raw.number ?? 1);
      const opts = Array.isArray(raw.options)
        ? ([
            String(raw.options[0] ?? ''),
            String(raw.options[1] ?? ''),
            String(raw.options[2] ?? ''),
            String(raw.options[3] ?? ''),
          ] as [string, string, string, string])
        : (['', '', '', ''] as [string, string, string, string]);

      const bq: BoardQuestion = {
        number: num,
        question: String(raw.question ?? ''),
        options: opts,
      };
      if (typeof raw.stimulusPrompt === 'string') {
        bq.stimulusPrompt = raw.stimulusPrompt;
      }
      if (typeof raw.stimulusBody === 'string') {
        bq.stimulusBody = raw.stimulusBody;
      }
      if (typeof raw.stimulusImage === 'string') {
        bq.stimulusImage = raw.stimulusImage;
        if (typeof raw.stimulusImageHeight === 'number') {
          bq.stimulusImageHeight = raw.stimulusImageHeight;
        }
      }
      if (Array.isArray(raw.statements)) {
        bq.statements = raw.statements.map((s) => String(s ?? ''));
      }
      if (typeof raw.subQuestion === 'string') {
        bq.subQuestion = raw.subQuestion;
      }
      if (Array.isArray(raw.optionImages)) {
        bq.optionImages = [
          typeof raw.optionImages[0] === 'string' ? raw.optionImages[0] : null,
          typeof raw.optionImages[1] === 'string' ? raw.optionImages[1] : null,
          typeof raw.optionImages[2] === 'string' ? raw.optionImages[2] : null,
          typeof raw.optionImages[3] === 'string' ? raw.optionImages[3] : null,
        ];
        if (typeof raw.optionImageHeight === 'number') {
          bq.optionImageHeight = raw.optionImageHeight;
        }
      }

      questions.push(bq);

      if (
        typeof raw.correctOption === 'number' &&
        raw.correctOption >= 0 &&
        raw.correctOption <= 3
      ) {
        answers[num] = raw.correctOption as OptionIndex;
      }
    }

    const keyConfig: ExamKeyConfig = {
      ...createEmptyKeyConfig(),
      id: summary.id,
      examTitle: summary.examTitle || summary.fileName,
      setterName: summary.setterName,
      expectedSetCode: summary.expectedSetCode,
      expectedSubjectCode: [...summary.expectedSubjectCode],
      answers,
      negativeMark: summary.negativeMark,
      durationMinutes: summary.durationMinutes,
      lang: summary.lang,
    };

    const questionPaper: QuestionPaperState = {
      meta: summary.paperMeta,
      questions,
      shuffleSeed: summary.shuffleSeed,
    };

    return { summary, keyConfig, questionPaper };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function createNewExamFileId(): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `exam_${Date.now()}_${rand}`;
}

export async function saveExamFileToFirestore(params: {
  examId: string;
  fileName: string;
  isExistingExam: boolean;
  isPublished: boolean;
  lang: OmrLanguage;
  keyConfig: ExamKeyConfig;
  questionPaper: QuestionPaperState;
}): Promise<ExamFileSummary> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Please sign in with Google in the Admin Portal before saving.');
  }

  const {
    examId,
    fileName,
    isExistingExam,
    isPublished,
    lang,
    keyConfig,
    questionPaper,
  } = params;

  const cleanFileName = (fileName.trim() || keyConfig.examTitle || 'Untitled Exam').slice(
    0,
    120
  );
  const digits =
    Array.isArray(keyConfig.expectedSubjectCode) &&
    keyConfig.expectedSubjectCode.length === 3
      ? keyConfig.expectedSubjectCode.map((d) =>
          typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 9 ? d : null
        )
      : [null, null, null];
  const subjectCodeStr = digits.every((d) => d !== null)
    ? digits.join('')
    : questionPaper.meta.sscSubjectCode ?? '';

  const activeQuestionCount = Math.max(
    questionPaper.questions.length,
    Object.keys(keyConfig.answers).length
  );

  const examPath = `exams/${examId}`;
  const questionsPath = `exams/${examId}/questions`;

  const sanitizedMeta = sanitizePaperMetaForFirestore(questionPaper.meta, lang);
  const shuffleSeed = Math.max(0, Math.round(questionPaper.shuffleSeed ?? 104729));

  try {
    const existingSnap = isExistingExam
      ? await getDocs(query(collection(db, questionsPath), limit(50)))
      : null;

    const existingDocsMap = new Map<
      string,
      { ref: DocumentReference<DocumentData>; ownerUid: string; createdAt: unknown }
    >();
    if (existingSnap) {
      for (const d of existingSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        existingDocsMap.set(d.id, {
          ref: d.ref,
          ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : uid,
          createdAt: data.createdAt,
        });
      }
    }

    const batch = writeBatch(db);
    const examRef = doc(db, 'exams', examId);

    if (isExistingExam) {
      batch.update(examRef, {
        fileName: cleanFileName,
        examTitle: (keyConfig.examTitle || cleanFileName).slice(0, 200),
        subjectCode: subjectCodeStr.slice(0, 10),
        subjectName: (questionPaper.meta.subjectName || cleanFileName).slice(0, 120),
        lang,
        questionCount: Math.min(50, activeQuestionCount),
        durationMinutes: Math.max(0, Math.min(300, keyConfig.durationMinutes)),
        negativeMark: Math.max(0, Math.min(5, keyConfig.negativeMark)),
        expectedSetCode: keyConfig.expectedSetCode ?? null,
        expectedSubjectCode: digits,
        setterName: (keyConfig.setterName || '').slice(0, 100),
        isPublished,
        shuffleSeed,
        paperMeta: sanitizedMeta,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(examRef, {
        id: examId,
        fileName: cleanFileName,
        examTitle: (keyConfig.examTitle || cleanFileName).slice(0, 200),
        subjectCode: subjectCodeStr.slice(0, 10),
        subjectName: (questionPaper.meta.subjectName || cleanFileName).slice(0, 120),
        lang,
        questionCount: Math.min(50, activeQuestionCount),
        durationMinutes: Math.max(0, Math.min(300, keyConfig.durationMinutes)),
        negativeMark: Math.max(0, Math.min(5, keyConfig.negativeMark)),
        expectedSetCode: keyConfig.expectedSetCode ?? null,
        expectedSubjectCode: digits,
        setterName: (keyConfig.setterName || '').slice(0, 100),
        isPublished,
        shuffleSeed,
        paperMeta: sanitizedMeta,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const keptDocIds = new Set<string>();
    const questionsToWrite: Array<{ q: BoardQuestion; correct: OptionIndex | null }> = [];

    if (questionPaper.questions.length > 0) {
      for (const q of questionPaper.questions.slice(0, 50)) {
        questionsToWrite.push({
          q,
          correct: keyConfig.answers[q.number] ?? null,
        });
      }
    } else {
      // OMR-only answer key exam (no printed questions)
      const keyNums = Object.keys(keyConfig.answers)
        .map(Number)
        .filter((n) => n >= 1 && n <= 50)
        .sort((a, b) => a - b);
      for (const num of keyNums) {
        questionsToWrite.push({
          q: {
            number: num,
            question: '',
            options: ['', '', '', ''],
          },
          correct: keyConfig.answers[num] ?? null,
        });
      }
    }

    for (const item of questionsToWrite) {
      const qDocId = `q_${item.q.number}`;
      keptDocIds.add(qDocId);
      const qRef = doc(db, questionsPath, qDocId);
      const prevMeta = existingDocsMap.get(qDocId);

      if (prevMeta) {
        const sanitized = sanitizeQuestionForFirestore({
          examId,
          q: item.q,
          correctOption: item.correct,
          ownerUid: prevMeta.ownerUid,
        });
        // Use set() with preserved createdAt & ownerUid so removed optional fields (e.g. deleted stem image) are cleared cleanly
        batch.set(qRef, {
          ...sanitized,
          createdAt: prevMeta.createdAt,
          updatedAt: serverTimestamp(),
        });
      } else {
        const sanitized = sanitizeQuestionForFirestore({
          examId,
          q: item.q,
          correctOption: item.correct,
          ownerUid: uid,
        });
        batch.set(qRef, {
          ...sanitized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Delete any removed questions
    for (const [docId, prevMeta] of existingDocsMap.entries()) {
      if (!keptDocIds.has(docId)) {
        batch.delete(prevMeta.ref);
      }
    }

    await batch.commit();

    const nowMs = Date.now();
    return {
      id: examId,
      fileName: cleanFileName,
      examTitle: (keyConfig.examTitle || cleanFileName).slice(0, 200),
      subjectCode: subjectCodeStr.slice(0, 10),
      subjectName: (questionPaper.meta.subjectName || cleanFileName).slice(0, 120),
      lang,
      questionCount: Math.min(50, activeQuestionCount),
      durationMinutes: Math.max(0, Math.min(300, keyConfig.durationMinutes)),
      negativeMark: Math.max(0, Math.min(5, keyConfig.negativeMark)),
      expectedSetCode: keyConfig.expectedSetCode ?? null,
      expectedSubjectCode: digits,
      setterName: (keyConfig.setterName || '').slice(0, 100),
      isPublished,
      shuffleSeed,
      paperMeta: questionPaper.meta,
      ownerUid: uid,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, examPath);
  }
}

export async function toggleExamPublishInFirestore(
  exam: ExamFileSummary
): Promise<boolean> {
  const path = `exams/${exam.id}`;
  const nextState = !exam.isPublished;
  try {
    await updateDoc(doc(db, 'exams', exam.id), {
      isPublished: nextState,
      updatedAt: serverTimestamp(),
    });
    return nextState;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExamFileFromFirestore(examId: string): Promise<void> {
  const path = `exams/${examId}`;
  try {
    const qSnap = await getDocs(
      query(collection(db, `exams/${examId}/questions`), limit(50))
    );
    const batch = writeBatch(db);
    for (const d of qSnap.docs) {
      batch.delete(d.ref);
    }
    batch.delete(doc(db, 'exams', examId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export const DEFAULT_ADMIN_PASSWORD = 'admin1234';
const STORAGE_KEY_ADMIN_PASSWORD_RECORD = 'ssc_omr_admin_password_record_v1';

export interface AdminPasswordRecord {
  salt: string;
  passwordHash: string;
  source: 'cloud' | 'local';
}

function sha256FallbackHex(ascii: string): string {
  // Compact pure-JS SHA-256 fallback in case Web Crypto subtle is unavailable
  const rightRotate = (value: number, amount: number) =>
    (value >>> amount) | (value << (32 - amount));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';
  const words: number[] = [];
  const utf8 = unescape(encodeURIComponent(ascii));
  const asciiBitLength = utf8.length * 8;
  const hash: number[] = [];
  const k: number[] = [];
  let primeCounter = 0;

  const isComposite: Record<number, boolean> = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = true;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  let padded = utf8 + '\x80';
  while ((padded.length % 64) - 56) padded += '\x00';
  for (let i = 0; i < padded.length; i++) {
    const j = padded.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength | 0;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash[7] = hash[6];
      hash[6] = hash[5];
      hash[5] = hash[4];
      hash[4] = (hash[3] + temp1) | 0;
      hash[3] = hash[2];
      hash[2] = hash[1];
      hash[1] = hash[0];
      hash[0] = (temp1 + temp2) | 0;
    }
    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }
  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

async function computeSaltedSha256(salt: string, password: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    try {
      const bytes = new TextEncoder().encode(input);
      const digest = await window.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      return sha256FallbackHex(input);
    }
  }
  return sha256FallbackHex(input);
}

function generateRandomSaltHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function loadLocalAdminPasswordRecord(): AdminPasswordRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ADMIN_PASSWORD_RECORD);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AdminPasswordRecord>;
    if (
      typeof parsed.salt === 'string' &&
      parsed.salt.length >= 16 &&
      typeof parsed.passwordHash === 'string' &&
      /^[a-f0-9]{64}$/.test(parsed.passwordHash)
    ) {
      return {
        salt: parsed.salt,
        passwordHash: parsed.passwordHash,
        source: parsed.source === 'cloud' ? 'cloud' : 'local',
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveLocalAdminPasswordRecord(record: AdminPasswordRecord | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!record) {
      localStorage.removeItem(STORAGE_KEY_ADMIN_PASSWORD_RECORD);
    } else {
      localStorage.setItem(STORAGE_KEY_ADMIN_PASSWORD_RECORD, JSON.stringify(record));
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchCloudAdminPasswordRecord(): Promise<AdminPasswordRecord | null> {
  const path = 'settings/admin_portal';
  try {
    const snap = await getDoc(doc(db, 'settings', 'admin_portal'));
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data() as Record<string, unknown>;
    if (
      typeof data.salt === 'string' &&
      data.salt.length >= 16 &&
      typeof data.passwordHash === 'string' &&
      /^[a-f0-9]{64}$/.test(data.passwordHash)
    ) {
      const record: AdminPasswordRecord = {
        salt: data.salt,
        passwordHash: data.passwordHash,
        source: 'cloud',
      };
      saveLocalAdminPasswordRecord(record);
      return record;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function verifyAdminPortalPassword(
  inputPassword: string,
  record: AdminPasswordRecord | null
): Promise<boolean> {
  const trimmed = inputPassword.trim();
  if (!trimmed) return false;
  if (record) {
    const computed = await computeSaltedSha256(record.salt, trimmed);
    return computed === record.passwordHash;
  }
  return trimmed === DEFAULT_ADMIN_PASSWORD;
}

export async function saveCustomAdminPassword(newPassword: string): Promise<{
  record: AdminPasswordRecord;
  syncedToCloud: boolean;
}> {
  const trimmed = newPassword.trim();
  if (trimmed.length < 4) {
    throw new Error('Password must be at least 4 characters long.');
  }
  const salt = generateRandomSaltHex(16);
  const passwordHash = await computeSaltedSha256(salt, trimmed);
  const currentUser = auth.currentUser;
  const isVerifiedAdmin = Boolean(
    currentUser && currentUser.email === ADMIN_EMAIL && currentUser.emailVerified
  );

  if (isVerifiedAdmin && currentUser) {
    const path = 'settings/admin_portal';
    try {
      await setDoc(doc(db, 'settings', 'admin_portal'), {
        salt,
        passwordHash,
        updatedByUid: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      const cloudRecord: AdminPasswordRecord = {
        salt,
        passwordHash,
        source: 'cloud',
      };
      saveLocalAdminPasswordRecord(cloudRecord);
      return { record: cloudRecord, syncedToCloud: true };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  const localRecord: AdminPasswordRecord = {
    salt,
    passwordHash,
    source: 'local',
  };
  saveLocalAdminPasswordRecord(localRecord);
  return { record: localRecord, syncedToCloud: false };
}

export async function syncPendingLocalAdminPasswordToCloud(
  record: AdminPasswordRecord
): Promise<AdminPasswordRecord | null> {
  const currentUser = auth.currentUser;
  if (
    !currentUser ||
    currentUser.email !== ADMIN_EMAIL ||
    !currentUser.emailVerified ||
    record.source !== 'local'
  ) {
    return null;
  }
  const path = 'settings/admin_portal';
  try {
    await setDoc(doc(db, 'settings', 'admin_portal'), {
      salt: record.salt,
      passwordHash: record.passwordHash,
      updatedByUid: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
    const synced: AdminPasswordRecord = {
      salt: record.salt,
      passwordHash: record.passwordHash,
      source: 'cloud',
    };
    saveLocalAdminPasswordRecord(synced);
    return synced;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function resetAdminPasswordToDefault(): Promise<{
  deletedFromCloud: boolean;
}> {
  saveLocalAdminPasswordRecord(null);
  const currentUser = auth.currentUser;
  if (currentUser && currentUser.email === ADMIN_EMAIL && currentUser.emailVerified) {
    const path = 'settings/admin_portal';
    try {
      await deleteDoc(doc(db, 'settings', 'admin_portal'));
      return { deletedFromCloud: true };
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
  return { deletedFromCloud: false };
}
