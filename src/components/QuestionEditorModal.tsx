import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FileText,
  ImagePlus,
  Languages,
  Loader2,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ExamKeyConfig,
  OmrLanguage,
  OptionIndex,
  getOptionLetters,
  parseQuickAnswerText,
  toLocalizedNumber,
} from '../utils/omr';
import {
  BoardQuestion,
  QuestionPaperMeta,
  applySscSubjectToMeta,
  compressStemImageFile,
  getSampleBanglaBoardPaper,
  getSampleEnglishBoardPaper,
  parseBulkQuestions,
  serializeQuestionsToEditableText,
} from '../utils/questionPaper';
import { translatePaperViaApi } from '../utils/questionTranslator';
import {
  SSC_GROUP_LABELS,
  SSC_SUBJECTS,
  SscGroup,
  formatSscSubjectOptionLabel,
} from '../utils/sscSubjects';

const GROUP_ORDER: SscGroup[] = [
  'compulsory',
  'science',
  'business',
  'humanities',
  'elective',
];

export type EditorTab = 'edit' | 'header' | 'bulk' | 'settings';

const SAMPLE_25_ANSWERS: Record<number, OptionIndex> = {
  1: 0, 2: 2, 3: 1, 4: 3, 5: 0,
  6: 1, 7: 2, 8: 0, 9: 3, 10: 1,
  11: 2, 12: 0, 13: 3, 14: 1, 15: 2,
  16: 0, 17: 1, 18: 3, 19: 2, 20: 0,
  21: 1, 22: 2, 23: 0, 24: 3, 25: 1,
};

interface QuestionEditorModalProps {
  open: boolean;
  lang: OmrLanguage;
  initialTab?: EditorTab;
  initialQuestionNumber?: number | null;
  currentMeta: QuestionPaperMeta;
  currentQuestions: BoardQuestion[];
  currentKeyAnswers: Record<number, OptionIndex>;
  currentSetCode: OptionIndex | null;
  currentKeyConfig: ExamKeyConfig;
  showQuestionAnswerMarks: boolean;
  onClose: () => void;
  onApplyQuestions: (params: {
    questions: BoardQuestion[];
    detectedAnswers: Record<number, OptionIndex>;
    syncAnswers: boolean;
    meta: QuestionPaperMeta;
    subjectCode?: [number, number, number];
    setCode?: OptionIndex | null;
    switchToLang?: OmrLanguage;
    keySettings?: {
      examTitle: string;
      setterName: string;
      lockPin: string;
      negativeMark: number;
      durationMinutes: number;
    };
    showQuestionAnswerMarks?: boolean;
  }) => void;
  onClearQuestions: () => void;
}

const SAMPLE_FORMAT_GUIDE_BN = `১। ১৯৭১ সালের ২৫ শে মে কোন কবির জন্মজয়ন্তী ছিল?
(ক) মাইকেল মধুসূদন দত্ত  (খ) রবীন্দ্রনাথ ঠাকুর
(গ) কাজী নজরুল ইসলাম   (ঘ) জীবনানন্দ দাশ
উত্তর: গ

উদ্দীপকটি পড়ে ২ ও ৩ নং প্রশ্নের উত্তর দাও :
বাঙালি হয়েও চুমকি বাংলাভাষাকে বিকৃত করে কথা বলে।
২। উদ্দীপকের চুমকির সাথে কোন কবিতার সাদৃশ্য রয়েছে?
i. বঙ্গবাণী
ii. কপোতাক্ষ নদ
iii. আমার পরিচয়
নিচের কোনটি ঠিক?
(ক) i  (খ) ii  (গ) i ও iii  (ঘ) i, ii ও iii
উত্তর: ক`;

const SAMPLE_FORMAT_GUIDE_EN = `1. What is the angle made by √3x + y - 5 = 0 with positive x-axis?
(A) 30°   (B) 60°
(C) 120°  (D) 150°
Ans: C

Passage: Answer questions 2 based on the text below.
Px² - 18x + 18 = 0 is a quadratic equation.
2. For this equation—
i. Degree is 2
ii. Constant term is 18
iii. Coefficient of x is 18
Which of the following is correct?
(A) i & ii  (B) i & iii  (C) ii & iii  (D) i, ii & iii
Ans: A`;

function createBlankQuestion(number: number): BoardQuestion {
  return {
    number,
    question: '',
    options: ['', '', '', ''],
  };
}

export const QuestionEditorModal: React.FC<QuestionEditorModalProps> = ({
  open,
  lang,
  initialTab = 'edit',
  initialQuestionNumber = null,
  currentMeta,
  currentQuestions,
  currentKeyAnswers,
  currentSetCode,
  currentKeyConfig,
  showQuestionAnswerMarks,
  onClose,
  onApplyQuestions,
  onClearQuestions,
}) => {
  const [activeTab, setActiveTab] = useState<EditorTab>(initialTab);
  const [draftMeta, setDraftMeta] = useState<QuestionPaperMeta>(currentMeta);
  const [draftQuestions, setDraftQuestions] = useState<BoardQuestion[]>(() =>
    currentQuestions.length > 0 ? currentQuestions.map((q) => ({ ...q, options: [...q.options] as [string, string, string, string], statements: q.statements ? [...q.statements] : undefined })) : []
  );
  const [draftAnswers, setDraftAnswers] = useState<Record<number, OptionIndex>>(() => ({
    ...currentKeyAnswers,
  }));
  const [draftSetCode, setDraftSetCode] = useState<OptionIndex | null>(currentSetCode);
  const [draftExamTitle, setDraftExamTitle] = useState<string>(currentKeyConfig.examTitle);
  const [draftSetterName, setDraftSetterName] = useState<string>(currentKeyConfig.setterName);
  const [draftLockPin, setDraftLockPin] = useState<string>(currentKeyConfig.lockPin);
  const [draftNegativeMark, setDraftNegativeMark] = useState<number>(currentKeyConfig.negativeMark);
  const [draftDurationMinutes, setDraftDurationMinutes] = useState<number>(currentKeyConfig.durationMinutes);
  const [draftShowAnswerMarks, setDraftShowAnswerMarks] = useState<boolean>(showQuestionAnswerMarks);
  const [quickKeyText, setQuickKeyText] = useState<string>('');
  const [quickKeyMessage, setQuickKeyMessage] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(() => {
    if (initialQuestionNumber && currentQuestions.length > 0) {
      const idx = currentQuestions.findIndex((q) => q.number === initialQuestionNumber);
      if (idx >= 0) return idx;
    }
    return 0;
  });

  // Bulk import tab state
  const [bulkText, setBulkText] = useState<string>(() =>
    currentQuestions.length > 0
      ? serializeQuestionsToEditableText(currentQuestions, currentKeyAnswers, lang)
      : ''
  );
  const [syncAnswers, setSyncAnswers] = useState(true);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [showGuide, setShowGuide] = useState(false);

  // Translation state
  const [isTranslating, setIsTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translateStatus, setTranslateStatus] = useState<string | null>(null);
  const [pendingSwitchLang, setPendingSwitchLang] = useState<OmrLanguage | undefined>(undefined);

  // Stem & option image upload state
  const [stemImagePanelOpen, setStemImagePanelOpen] = useState(false);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const stemImageInputRef = useRef<HTMLInputElement | null>(null);
  const optionImageInputRefs = useRef<(HTMLInputElement | null)[]>([null, null, null, null]);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setDraftMeta(currentMeta);
    setDraftQuestions(
      currentQuestions.map((q) => ({
        ...q,
        options: [...q.options] as [string, string, string, string],
        optionImages: q.optionImages
          ? ([...q.optionImages] as [string | null, string | null, string | null, string | null])
          : undefined,
        statements: q.statements ? [...q.statements] : undefined,
      }))
    );
    setDraftAnswers({ ...currentKeyAnswers });
    setDraftSetCode(currentSetCode);
    setDraftExamTitle(currentKeyConfig.examTitle);
    setDraftSetterName(currentKeyConfig.setterName);
    setDraftLockPin(currentKeyConfig.lockPin);
    setDraftNegativeMark(currentKeyConfig.negativeMark);
    setDraftDurationMinutes(currentKeyConfig.durationMinutes);
    setDraftShowAnswerMarks(showQuestionAnswerMarks);
    setQuickKeyText('');
    setQuickKeyMessage(null);
    setBulkText(
      currentQuestions.length > 0
        ? serializeQuestionsToEditableText(currentQuestions, currentKeyAnswers, lang)
        : ''
    );
    if (initialQuestionNumber && currentQuestions.length > 0) {
      const idx = currentQuestions.findIndex((q) => q.number === initialQuestionNumber);
      setSelectedIndex(idx >= 0 ? idx : 0);
    } else {
      setSelectedIndex(0);
    }
    setTranslateError(null);
    setTranslateStatus(null);
    setPendingSwitchLang(undefined);
    setStemImagePanelOpen(false);
  }, [
    open,
    initialTab,
    initialQuestionNumber,
    currentMeta,
    currentQuestions,
    currentKeyAnswers,
    currentSetCode,
    currentKeyConfig,
    showQuestionAnswerMarks,
    lang,
  ]);

  const parsedBulk = useMemo(() => parseBulkQuestions(bulkText), [bulkText]);
  const detectedBulkAnswerCount = Object.keys(parsedBulk.detectedAnswers).length;

  if (!open) return null;

  const displayLang = pendingSwitchLang ?? lang;
  const letters = getOptionLetters(displayLang);
  const activeQ = draftQuestions[selectedIndex] ?? null;

  const syncBulkFromDraft = (qs: BoardQuestion[], ans: Record<number, OptionIndex>, useLang: OmrLanguage) => {
    setBulkText(qs.length > 0 ? serializeQuestionsToEditableText(qs, ans, useLang) : '');
  };

  const updateActiveQuestion = (updater: (q: BoardQuestion) => BoardQuestion) => {
    setDraftQuestions((prev) => {
      const next = prev.map((item, idx) => (idx === selectedIndex ? updater(item) : item));
      syncBulkFromDraft(next, draftAnswers, displayLang);
      return next;
    });
  };

  const handleAddQuestion = () => {
    if (draftQuestions.length >= 50) return;
    const maxNo =
      draftQuestions.length > 0
        ? Math.max(...draftQuestions.map((q) => q.number))
        : 0;
    const nextNo = Math.min(50, maxNo + 1);
    const newQ = createBlankQuestion(nextNo);
    const nextList = [...draftQuestions, newQ];
    setDraftQuestions(nextList);
    setSelectedIndex(nextList.length - 1);
    syncBulkFromDraft(nextList, draftAnswers, displayLang);
    setActiveTab('edit');
  };

  const handleDeleteActiveQuestion = () => {
    if (!activeQ) return;
    const removedNum = activeQ.number;
    const nextList = draftQuestions.filter((_, idx) => idx !== selectedIndex);
    const nextAnswers = { ...draftAnswers };
    delete nextAnswers[removedNum];
    setDraftQuestions(nextList);
    setDraftAnswers(nextAnswers);
    setSelectedIndex(Math.max(0, Math.min(selectedIndex, nextList.length - 1)));
    syncBulkFromDraft(nextList, nextAnswers, displayLang);
  };

  const handleToggleOptionCorrect = (qNo: number, optIdx: OptionIndex) => {
    setDraftAnswers((prev) => {
      const next = { ...prev };
      if (next[qNo] === optIdx) {
        delete next[qNo];
      } else {
        next[qNo] = optIdx;
      }
      syncBulkFromDraft(draftQuestions, next, displayLang);
      return next;
    });
  };

  const handleToggleStimulus = () => {
    if (!activeQ) return;
    updateActiveQuestion((q) => {
      if (q.stimulusPrompt !== undefined || q.stimulusBody !== undefined) {
        const copy = { ...q };
        delete copy.stimulusPrompt;
        delete copy.stimulusBody;
        return copy;
      }
      return {
        ...q,
        stimulusPrompt:
          displayLang === 'bn'
            ? `উদ্দীপকটি পড়ে ${toLocalizedNumber(q.number, 'bn')} নং প্রশ্নের উত্তর দাও :`
            : `Read the passage and answer question ${q.number}:`,
        stimulusBody: '',
      };
    });
  };

  const handleToggleStatements = () => {
    if (!activeQ) return;
    updateActiveQuestion((q) => {
      if (q.statements && q.statements.length > 0) {
        const copy = { ...q };
        delete copy.statements;
        delete copy.subQuestion;
        return copy;
      }
      return {
        ...q,
        statements: ['', '', ''],
        subQuestion:
          displayLang === 'bn'
            ? 'নিচের কোনটি সঠিক?'
            : 'Which of the following is correct?',
      };
    });
  };

  const handleStemImageBlob = async (blob: Blob) => {
    if (!activeQ) return;
    setIsProcessingImage(true);
    setTranslateError(null);
    try {
      const dataUrl = await compressStemImageFile(blob);
      updateActiveQuestion((q) => ({
        ...q,
        stimulusImage: dataUrl,
        stimulusImageHeight: q.stimulusImageHeight ?? 105,
      }));
      setStemImagePanelOpen(true);
    } catch (err) {
      setTranslateError(
        err instanceof Error ? err.message : 'Failed to load stem image.'
      );
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleStemImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handleStemImageBlob(file);
  };

  const handleStemImagePaste = async (
    e: React.ClipboardEvent<HTMLDivElement>
  ) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (!imgItem) return;
    const blob = imgItem.getAsFile();
    if (!blob) return;
    e.preventDefault();
    await handleStemImageBlob(blob);
  };

  const handleRemoveStemImage = () => {
    if (!activeQ) return;
    updateActiveQuestion((q) => {
      const copy = { ...q };
      delete copy.stimulusImage;
      delete copy.stimulusImageHeight;
      return copy;
    });
    setStemImagePanelOpen(false);
  };

  const handleOptionImageBlob = async (optIdx: OptionIndex, blob: Blob) => {
    if (!activeQ) return;
    setIsProcessingImage(true);
    setTranslateError(null);
    try {
      const dataUrl = await compressStemImageFile(blob, 360, 240);
      updateActiveQuestion((q) => {
        const nextImgs: [string | null, string | null, string | null, string | null] =
          q.optionImages
            ? ([...q.optionImages] as [string | null, string | null, string | null, string | null])
            : [null, null, null, null];
        nextImgs[optIdx] = dataUrl;
        return {
          ...q,
          optionImages: nextImgs,
          optionImageHeight: q.optionImageHeight ?? 44,
        };
      });
    } catch (err) {
      setTranslateError(
        err instanceof Error ? err.message : 'Failed to load option photo.'
      );
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleOptionImageFileChange = async (
    optIdx: OptionIndex,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handleOptionImageBlob(optIdx, file);
  };

  const handleOptionImagePaste = async (
    optIdx: OptionIndex,
    e: React.ClipboardEvent<HTMLDivElement>
  ) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (!imgItem) return;
    const blob = imgItem.getAsFile();
    if (!blob) return;
    e.preventDefault();
    await handleOptionImageBlob(optIdx, blob);
  };

  const handleRemoveOptionImage = (optIdx: OptionIndex) => {
    if (!activeQ) return;
    updateActiveQuestion((q) => {
      if (!q.optionImages) return q;
      const nextImgs = [...q.optionImages] as [
        string | null,
        string | null,
        string | null,
        string | null
      ];
      nextImgs[optIdx] = null;
      const hasAny = nextImgs.some((img) => Boolean(img));
      const copy = { ...q };
      if (hasAny) {
        copy.optionImages = nextImgs;
      } else {
        delete copy.optionImages;
        delete copy.optionImageHeight;
      }
      return copy;
    });
  };

  const attachExistingStemImages = (
    nextList: BoardQuestion[],
    prevList: BoardQuestion[]
  ): BoardQuestion[] => {
    const byNum = new Map<number, BoardQuestion>();
    prevList.forEach((pq) => {
      if (pq.stimulusImage || pq.optionImages?.some(Boolean)) {
        byNum.set(pq.number, pq);
      }
    });
    return nextList.map((nq) => {
      const match = byNum.get(nq.number);
      if (!match) return nq;
      const merged = { ...nq };
      if (match.stimulusImage && !merged.stimulusImage) {
        merged.stimulusImage = match.stimulusImage;
        merged.stimulusImageHeight = match.stimulusImageHeight;
      }
      if (match.optionImages && !merged.optionImages) {
        merged.optionImages = [...match.optionImages] as [
          string | null,
          string | null,
          string | null,
          string | null
        ];
        merged.optionImageHeight = match.optionImageHeight;
      }
      return merged;
    });
  };

  const handleApplyParsedBulkToEditor = () => {
    if (parsedBulk.questions.length === 0) return;

    let finalQuestions = attachExistingStemImages(
      parsedBulk.questions,
      draftQuestions
    );
    let finalAnswers = { ...draftAnswers, ...parsedBulk.detectedAnswers };

    if (importMode === 'append' && draftQuestions.length > 0) {
      const startNum = Math.max(...draftQuestions.map((q) => q.number)) + 1;
      const appended: BoardQuestion[] = [];
      const mergedAns: Record<number, OptionIndex> = { ...draftAnswers };

      parsedBulk.questions.forEach((q, idx) => {
        const newNum = startNum + idx;
        if (newNum <= 50) {
          appended.push({ ...q, number: newNum });
          if (parsedBulk.detectedAnswers[q.number] !== undefined) {
            mergedAns[newNum] = parsedBulk.detectedAnswers[q.number];
          }
        }
      });
      finalQuestions = [...draftQuestions, ...appended].slice(0, 50);
      finalAnswers = mergedAns;
    } else if (!syncAnswers) {
      finalAnswers = { ...draftAnswers };
    }

    setDraftQuestions(finalQuestions);
    setDraftAnswers(finalAnswers);
    setSelectedIndex(0);
    setActiveTab('edit');
  };

  const handleTranslateSingleQuestion = async (targetLang: OmrLanguage) => {
    if (!activeQ || !activeQ.question.trim()) return;
    setIsTranslating(true);
    setTranslateError(null);
    setTranslateStatus(null);
    try {
      const res = await translatePaperViaApi({
        targetLang,
        questions: [activeQ],
      });
      if (res.questions[0]) {
        const translatedQ = res.questions[0];
        const nextList = draftQuestions.map((item, idx) =>
          idx === selectedIndex ? translatedQ : item
        );
        setDraftQuestions(nextList);
        syncBulkFromDraft(nextList, draftAnswers, targetLang);
        setTranslateStatus(
          targetLang === 'bn'
            ? `Question ${activeQ.number} converted to বাংলা.`
            : `Question ${activeQ.number} converted to English.`
        );
      }
    } catch (err) {
      setTranslateError(
        err instanceof Error ? err.message : 'Failed to translate question.'
      );
    } finally {
      setIsTranslating(false);
    }
  };

  const handleTranslateWholePaper = async (targetLang: OmrLanguage) => {
    const questionsToTranslate =
      activeTab === 'bulk' && parsedBulk.questions.length > 0
        ? parsedBulk.questions
        : draftQuestions;

    if (questionsToTranslate.length === 0 && !draftMeta.subjectName) return;

    setIsTranslating(true);
    setTranslateError(null);
    setTranslateStatus(null);
    try {
      const res = await translatePaperViaApi({
        targetLang,
        questions: questionsToTranslate,
        meta: draftMeta,
      });

      const nextQs = res.questions;
      const nextMeta = res.meta
        ? ({ ...draftMeta, ...res.meta } as QuestionPaperMeta)
        : draftMeta;

      setDraftQuestions(nextQs);
      setDraftMeta(nextMeta);
      setPendingSwitchLang(targetLang);
      syncBulkFromDraft(nextQs, draftAnswers, targetLang);
      setTranslateStatus(
        targetLang === 'bn'
          ? `Converted ${nextQs.length} question(s) & header to বাংলা.`
          : `Converted ${nextQs.length} question(s) & header to English.`
      );
    } catch (err) {
      setTranslateError(
        err instanceof Error ? err.message : 'Failed to translate question paper.'
      );
    } finally {
      setIsTranslating(false);
    }
  };

  const handleSelectSscSubject = (code: string) => {
    setDraftMeta((prev) => applySscSubjectToMeta(prev, code, displayLang));
  };

  const renderSscSubjectSelector = (compact = false) => (
    <div
      className={
        compact
          ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-md px-3 py-2'
          : 'sm:col-span-2 bg-slate-50 border border-slate-200 rounded-md p-3'
      }
    >
      <label className="text-xs font-semibold text-slate-800 whitespace-nowrap">
        {displayLang === 'bn'
          ? 'এস.এস.সি বিষয় ও কোড নির্বাচন করুন'
          : 'SSC Subject & Code'}
      </label>
      <select
        value={draftMeta.sscSubjectCode || ''}
        onChange={(e) => handleSelectSscSubject(e.target.value)}
        className={`${
          compact ? 'sm:w-[320px]' : 'w-full mt-1.5'
        } px-3 py-1.5 text-xs font-bengali bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-600`}
      >
        <option value="">
          {displayLang === 'bn'
            ? '— কাস্টম / তালিকা থেকে বিষয় বেছে নিন —'
            : '— Custom / Select an SSC Subject —'}
        </option>
        {GROUP_ORDER.map((group) => (
          <optgroup key={group} label={SSC_GROUP_LABELS[group][displayLang]}>
            {SSC_SUBJECTS.filter((s) => s.group === group).map((sub) => (
              <option key={sub.code} value={sub.code}>
                {formatSscSubjectOptionLabel(sub, displayLang)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );

  const handleLoadBanglaSample = () => {
    const sample = getSampleBanglaBoardPaper();
    setDraftQuestions(sample.paper.questions);
    setDraftAnswers(sample.answers);
    setDraftMeta(sample.paper.meta);
    setDraftSetCode(sample.setCode);
    setSelectedIndex(0);
    setPendingSwitchLang('bn');
    syncBulkFromDraft(sample.paper.questions, sample.answers, 'bn');
    setActiveTab('edit');
  };

  const handleLoadEnglishSample = () => {
    const sample = getSampleEnglishBoardPaper();
    setDraftQuestions(sample.paper.questions);
    setDraftAnswers(sample.answers);
    setDraftMeta(sample.paper.meta);
    setDraftSetCode(sample.setCode);
    setSelectedIndex(0);
    setPendingSwitchLang('en');
    syncBulkFromDraft(sample.paper.questions, sample.answers, 'en');
    setActiveTab('edit');
  };

  const handleSave = () => {
    let finalQuestions = draftQuestions;
    let finalAnswers = { ...draftAnswers };

    if (activeTab === 'bulk' && bulkText.trim().length > 0 && parsedBulk.questions.length > 0) {
      if (importMode === 'append' && currentQuestions.length > 0) {
        const startNum = Math.max(...currentQuestions.map((q) => q.number)) + 1;
        const appended: BoardQuestion[] = [];
        const mergedAns: Record<number, OptionIndex> = { ...currentKeyAnswers };

        parsedBulk.questions.forEach((q, idx) => {
          const newNum = startNum + idx;
          if (newNum <= 50) {
            appended.push({ ...q, number: newNum });
            if (parsedBulk.detectedAnswers[q.number] !== undefined) {
              mergedAns[newNum] = parsedBulk.detectedAnswers[q.number];
            }
          }
        });
        finalQuestions = [...currentQuestions, ...appended].slice(0, 50);
        finalAnswers = mergedAns;
      } else {
        finalQuestions = attachExistingStemImages(
          parsedBulk.questions,
          draftQuestions
        );
        if (syncAnswers) {
          finalAnswers = parsedBulk.detectedAnswers;
        }
      }
    }

    // Filter out totally blank unsaved questions
    const cleanQuestions = finalQuestions.filter(
      (q) =>
        q.question.trim().length > 0 ||
        Boolean(q.stimulusImage) ||
        q.options.some((o) => o.trim().length > 0) ||
        Boolean(q.optionImages?.some((img) => Boolean(img)))
    );

    const updatedMeta: QuestionPaperMeta = {
      ...draftMeta,
      fullMarksText:
        cleanQuestions.length > 0
          ? String(cleanQuestions.length)
          : draftMeta.fullMarksText,
    };

    const digits = updatedMeta.subjectCodeDigits;
    const validDigits =
      digits &&
      digits.length === 3 &&
      digits.every((d) => typeof d === 'number')
        ? ([digits[0]!, digits[1]!, digits[2]!] as [number, number, number])
        : undefined;

    onApplyQuestions({
      questions: cleanQuestions,
      detectedAnswers: finalAnswers,
      syncAnswers: true,
      meta: updatedMeta,
      subjectCode: validDigits,
      setCode: draftSetCode,
      switchToLang: pendingSwitchLang,
      keySettings: {
        examTitle: draftExamTitle,
        setterName: draftSetterName,
        lockPin: draftLockPin,
        negativeMark: draftNegativeMark,
        durationMinutes: draftDurationMinutes,
      },
      showQuestionAnswerMarks: draftShowAnswerMarks,
    });
    onClose();
  };

  const handleBulkQuickKeyParse = () => {
    const parsed = parseQuickAnswerText(quickKeyText);
    const count = Object.keys(parsed).length;
    if (count === 0) {
      setQuickKeyMessage('No valid options found. Use ক খ গ ঘ / A B C D or 1:ক 2:খ.');
      return;
    }
    const merged = { ...draftAnswers, ...parsed };
    setDraftAnswers(merged);
    syncBulkFromDraft(draftQuestions, merged, displayLang);
    setQuickKeyMessage(`Applied ${count} answer${count > 1 ? 's' : ''} to the OMR key.`);
    setQuickKeyText('');
  };

  const handleLoadSampleKeyInModal = () => {
    const merged = { ...SAMPLE_25_ANSWERS };
    setDraftAnswers(merged);
    if (!draftExamTitle) {
      setDraftExamTitle('SSC Practice Model Test (25 MCQ)');
    }
    if (!draftSetterName) {
      setDraftSetterName('Board Sample Key');
    }
    syncBulkFromDraft(draftQuestions, merged, displayLang);
    setQuickKeyMessage('Loaded 25-question demo answer key.');
  };

  const handleClearKeyInModal = () => {
    setDraftAnswers({});
    syncBulkFromDraft(draftQuestions, {}, displayLang);
    setQuickKeyMessage('Cleared all answer key bubbles.');
  };

  const activeDraftKeyCount = Object.keys(draftAnswers).length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-3 sm:p-5 no-print">
      <div className="bg-white border border-slate-200 rounded-lg max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <FilePlus2 className="w-4 h-4 text-pink-700" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Question Paper Editor & Translator
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs + Automated Paper Translator Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 bg-slate-50 border-b border-slate-200">
          <div
            className="inline-flex items-center bg-slate-200/70 p-0.5 rounded-md"
            role="tablist"
          >
            <button
              type="button"
              onClick={() => setActiveTab('edit')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                activeTab === 'edit'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Edit Questions ({draftQuestions.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('header')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                activeTab === 'header'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Paper Header & SSC Code
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bulk')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                activeTab === 'bulk'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bulk Import
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Settings2 className="w-3 h-3" />
              Exam & OMR Key ({activeDraftKeyCount})
            </button>
          </div>

          {/* Instant One-Click Full Paper Translator */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 mr-0.5">
              <Languages className="w-3.5 h-3.5 text-pink-700" />
              Convert Paper:
            </span>
            <button
              type="button"
              disabled={isTranslating || (draftQuestions.length === 0 && parsedBulk.questions.length === 0)}
              onClick={() => handleTranslateWholePaper('bn')}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bengali font-semibold text-pink-800 bg-pink-50 hover:bg-pink-100 border border-pink-200 rounded transition-colors disabled:opacity-40 cursor-pointer"
            >
              {isTranslating ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
              → বাংলা
            </button>
            <button
              type="button"
              disabled={isTranslating || (draftQuestions.length === 0 && parsedBulk.questions.length === 0)}
              onClick={() => handleTranslateWholePaper('en')}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors disabled:opacity-40 cursor-pointer"
            >
              {isTranslating ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
              → English
            </button>
          </div>
        </div>

        {/* Translation Feedback Banner */}
        {(translateError || translateStatus) && (
          <div
            className={`px-5 py-2 text-xs flex items-center justify-between gap-2 border-b ${
              translateError
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {translateError ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{translateError || translateStatus}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setTranslateError(null);
                setTranslateStatus(null);
              }}
              className="text-xs underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeTab === 'edit' && (
            <>
              {/* Question Number Strip + Add Button */}
              <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-slate-200">
                {draftQuestions.map((q, idx) => {
                  const isActive = idx === selectedIndex;
                  const hasKey = draftAnswers[q.number] !== undefined;
                  return (
                    <button
                      key={`${q.number}-${idx}`}
                      type="button"
                      onClick={() => setSelectedIndex(idx)}
                      className={`px-2.5 py-1 text-xs font-mono-tabular font-semibold rounded border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-pink-700 text-white border-pink-700'
                          : hasKey
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      Q{q.number}
                    </button>
                  );
                })}
                {draftQuestions.length < 50 && (
                  <button
                    type="button"
                    onClick={handleAddQuestion}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-pink-800 bg-pink-50 hover:bg-pink-100 border border-pink-200 rounded cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Question
                  </button>
                )}
              </div>

              {!activeQ ? (
                <div className="py-10 text-center space-y-3 border border-dashed border-slate-300 rounded-md">
                  <p className="text-sm font-semibold text-slate-800">
                    No questions in the paper yet
                  </p>
                  <p className="text-xs text-slate-600 max-w-md mx-auto">
                    Add questions one-by-one here, paste multiple questions in Bulk Import, or load a sample board paper.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleAddQuestion}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-md cursor-pointer"
                      style={{ backgroundColor: '#D11479' }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create Question 1
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('bulk')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                    >
                      <FilePlus2 className="w-3.5 h-3.5 text-pink-700" />
                      Open Bulk Import
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Per-Question Top Bar: Q Number + Optional Parts + Single-Q Translate + Delete */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                        <span>Question #</span>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={activeQ.number}
                          onChange={(e) => {
                            const val = Math.max(
                              1,
                              Math.min(50, Number(e.target.value) || 1)
                            );
                            const oldNum = activeQ.number;
                            updateActiveQuestion((q) => ({ ...q, number: val }));
                            if (draftAnswers[oldNum] !== undefined && oldNum !== val) {
                              setDraftAnswers((prev) => {
                                const next = { ...prev };
                                next[val] = next[oldNum];
                                delete next[oldNum];
                                return next;
                              });
                            }
                          }}
                          className="w-14 px-2 py-1 text-xs font-mono-tabular font-bold bg-white border border-slate-300 rounded"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={handleToggleStimulus}
                        className={`px-2.5 py-1 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                          activeQ.stimulusPrompt !== undefined ||
                          activeQ.stimulusBody !== undefined
                            ? 'bg-slate-800 text-white border-slate-800'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {activeQ.stimulusPrompt !== undefined ||
                        activeQ.stimulusBody !== undefined
                          ? '− Remove Passage'
                          : '+ Passage / উদ্দীপক'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (activeQ.stimulusImage) {
                            setStemImagePanelOpen((prev) => !prev);
                          } else {
                            setStemImagePanelOpen((prev) => !prev);
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                          activeQ.stimulusImage || stemImagePanelOpen
                            ? 'bg-pink-700 text-white border-pink-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        {activeQ.stimulusImage ? 'Stem Image ✓' : '+ Stem Image'}
                      </button>

                      <button
                        type="button"
                        onClick={handleToggleStatements}
                        className={`px-2.5 py-1 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                          activeQ.statements && activeQ.statements.length > 0
                            ? 'bg-slate-800 text-white border-slate-800'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {activeQ.statements && activeQ.statements.length > 0
                          ? '− Remove i, ii, iii'
                          : '+ Statements (i, ii, iii)'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isTranslating || !activeQ.question.trim()}
                        onClick={() => handleTranslateSingleQuestion('bn')}
                        title="Translate this question to Bangla"
                        className="px-2 py-1 text-[11px] font-bengali font-semibold text-pink-800 bg-pink-50 hover:bg-pink-100 border border-pink-200 rounded disabled:opacity-40 cursor-pointer"
                      >
                        Q → বাংলা
                      </button>
                      <button
                        type="button"
                        disabled={isTranslating || !activeQ.question.trim()}
                        onClick={() => handleTranslateSingleQuestion('en')}
                        title="Translate this question to English"
                        className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                      >
                        Q → Eng
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteActiveQuestion}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                        title="Delete this question"
                        aria-label="Delete question"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Stimulus / Passage Fields & Stem Image Upload */}
                  {(activeQ.stimulusPrompt !== undefined ||
                    activeQ.stimulusBody !== undefined ||
                    activeQ.stimulusImage ||
                    stemImagePanelOpen) && (
                    <div
                      onPaste={handleStemImagePaste}
                      className="bg-amber-50/50 border border-amber-200 rounded-md p-3 space-y-2.5"
                    >
                      {(activeQ.stimulusPrompt !== undefined ||
                        activeQ.stimulusBody !== undefined) && (
                        <>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Stimulus Prompt (e.g. উদ্দীপকটি পড়ে ৪ ও ৫ নং প্রশ্নের উত্তর দাও :)
                            </label>
                            <input
                              type="text"
                              value={activeQ.stimulusPrompt ?? ''}
                              onChange={(e) =>
                                updateActiveQuestion((q) => ({
                                  ...q,
                                  stimulusPrompt: e.target.value,
                                }))
                              }
                              className="w-full px-3 py-1.5 text-xs font-bengali bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Stimulus / Passage Text
                            </label>
                            <textarea
                              rows={2}
                              value={activeQ.stimulusBody ?? ''}
                              onChange={(e) =>
                                updateActiveQuestion((q) => ({
                                  ...q,
                                  stimulusBody: e.target.value,
                                }))
                              }
                              className="w-full px-3 py-1.5 text-xs font-bengali bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                            />
                          </div>
                        </>
                      )}

                      {/* Stem Image / Diagram Upload & Preview */}
                      <div className="pt-1 border-t border-amber-200/70 first:border-t-0 first:pt-0">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                            <ImagePlus className="w-3.5 h-3.5 text-pink-700" />
                            Stem Image / Figure (উদ্দীপকের চিত্র)
                          </span>
                          <input
                            ref={stemImageInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleStemImageFileChange}
                            className="hidden"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isProcessingImage}
                              onClick={() => stemImageInputRef.current?.click()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded cursor-pointer disabled:opacity-50"
                            >
                              {isProcessingImage ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Upload className="w-3 h-3" />
                              )}
                              {activeQ.stimulusImage ? 'Replace Image' : 'Upload Image'}
                            </button>
                            {activeQ.stimulusImage && (
                              <button
                                type="button"
                                onClick={handleRemoveStemImage}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                Remove
                              </button>
                            )}
                          </div>
                        </div>

                        {activeQ.stimulusImage ? (
                          <div className="bg-white border border-slate-200 rounded p-2.5 flex flex-col sm:flex-row items-center gap-3">
                            <div className="w-full sm:w-44 h-28 flex items-center justify-center bg-slate-50 border border-slate-200 rounded overflow-hidden p-1">
                              <img
                                src={activeQ.stimulusImage}
                                alt="Stem diagram preview"
                                className="max-h-full max-w-full object-contain"
                              />
                            </div>
                            <div className="flex-1 w-full space-y-1.5">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-slate-700">
                                  Height on Question Paper
                                </span>
                                <span className="font-mono-tabular font-bold text-slate-900">
                                  {activeQ.stimulusImageHeight ?? 105}px
                                </span>
                              </div>
                              <input
                                type="range"
                                min={55}
                                max={220}
                                step={5}
                                value={activeQ.stimulusImageHeight ?? 105}
                                onChange={(e) =>
                                  updateActiveQuestion((q) => ({
                                    ...q,
                                    stimulusImageHeight: Number(e.target.value),
                                  }))
                                }
                                className="w-full accent-pink-700 cursor-pointer"
                              />
                              <p className="text-[11px] text-slate-500">
                                Adjust height so diagrams fit neatly inside the question column. You can also paste (Ctrl+V) a new screenshot here.
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div
                            onClick={() => stemImageInputRef.current?.click()}
                            className="bg-white/80 hover:bg-white border border-dashed border-slate-300 rounded px-3 py-3 text-center text-xs text-slate-600 cursor-pointer transition-colors"
                          >
                            Click <strong>Upload Image</strong> to choose a PNG/JPG diagram, or press <strong>Ctrl+V</strong> here to paste a screenshot.
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Question Stem */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Question Stem
                    </label>
                    <textarea
                      rows={2}
                      value={activeQ.question}
                      onChange={(e) =>
                        updateActiveQuestion((q) => ({
                          ...q,
                          question: e.target.value,
                        }))
                      }
                      placeholder={
                        displayLang === 'bn'
                          ? 'প্রশ্ন লিখুন (অথবা ইংরেজিতে লিখে Q → বাংলা বাটনে চাপ দিন)...'
                          : 'Write the question here (or write in Bangla and click Q → Eng)...'
                      }
                      className="w-full px-3 py-2 text-sm font-bengali border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                    />
                  </div>

                  {/* Optional Roman Statements & Sub-question */}
                  {activeQ.statements && activeQ.statements.length > 0 && (
                    <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Statements (i, ii, iii)
                        </span>
                        {activeQ.statements.length < 4 && (
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveQuestion((q) => ({
                                ...q,
                                statements: [...(q.statements ?? []), ''],
                              }))
                            }
                            className="text-xs font-semibold text-pink-700 hover:text-pink-800 cursor-pointer"
                          >
                            + Add Statement
                          </button>
                        )}
                      </div>
                      {activeQ.statements.map((stmt, sIdx) => (
                        <div key={sIdx} className="flex items-center gap-2">
                          <span className="w-6 text-xs font-serif italic font-semibold text-slate-700">
                            {['i.', 'ii.', 'iii.', 'iv.'][sIdx]}
                          </span>
                          <input
                            type="text"
                            value={stmt}
                            onChange={(e) =>
                              updateActiveQuestion((q) => {
                                const nextStmts = [...(q.statements ?? [])];
                                nextStmts[sIdx] = e.target.value;
                                return { ...q, statements: nextStmts };
                              })
                            }
                            className="flex-1 px-2.5 py-1.5 text-xs font-bengali bg-white border border-slate-300 rounded"
                          />
                        </div>
                      ))}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1 mt-1">
                          Sub-question Line (e.g. নিচের কোনটি সঠিক?)
                        </label>
                        <input
                          type="text"
                          value={activeQ.subQuestion ?? ''}
                          onChange={(e) =>
                            updateActiveQuestion((q) => ({
                              ...q,
                              subQuestion: e.target.value,
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-bengali bg-white border border-slate-300 rounded"
                        />
                      </div>
                    </div>
                  )}

                  {/* 4 Options + Option Photos + OMR Answer Key Selector */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700">
                        Options, Option Photos & Right Answer Key
                      </label>
                      <span className="text-[11px] text-slate-500">
                        Select right answer circle · Upload or paste (Ctrl+V) photo per option
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {([0, 1, 2, 3] as OptionIndex[]).map((optIdx) => {
                        const isCorrect = draftAnswers[activeQ.number] === optIdx;
                        const optImg = activeQ.optionImages?.[optIdx] ?? null;
                        return (
                          <div
                            key={optIdx}
                            onPaste={(e) => handleOptionImagePaste(optIdx, e)}
                            className={`flex flex-col gap-2 p-2 rounded-md border transition-colors ${
                              isCorrect
                                ? 'border-emerald-500 bg-emerald-50/60'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  handleToggleOptionCorrect(activeQ.number, optIdx)
                                }
                                title="Mark as right answer"
                                className={`w-7 h-7 shrink-0 rounded-full text-xs font-bengali font-bold border flex items-center justify-center transition-colors cursor-pointer ${
                                  isCorrect
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-slate-100 text-slate-700 border-slate-300 hover:border-pink-600'
                                }`}
                              >
                                {letters[optIdx]}
                              </button>
                              <input
                                type="text"
                                value={activeQ.options[optIdx]}
                                onChange={(e) =>
                                  updateActiveQuestion((q) => {
                                    const nextOpts = [...q.options] as [
                                      string,
                                      string,
                                      string,
                                      string
                                    ];
                                    nextOpts[optIdx] = e.target.value;
                                    return { ...q, options: nextOpts };
                                  })
                                }
                                placeholder={
                                  optImg
                                    ? `Optional text (${letters[optIdx]})`
                                    : `Option ${letters[optIdx]}`
                                }
                                className="flex-1 min-w-0 text-xs font-bengali bg-transparent focus:outline-none text-slate-900"
                              />
                              <input
                                ref={(el) => {
                                  optionImageInputRefs.current[optIdx] = el;
                                }}
                                type="file"
                                accept="image/*"
                                onChange={(e) =>
                                  handleOptionImageFileChange(optIdx, e)
                                }
                                className="hidden"
                              />
                              <button
                                type="button"
                                disabled={isProcessingImage}
                                onClick={() =>
                                  optionImageInputRefs.current[optIdx]?.click()
                                }
                                title={
                                  optImg
                                    ? `Replace photo for Option ${letters[optIdx]}`
                                    : `Add photo for Option ${letters[optIdx]}`
                                }
                                className={`p-1.5 rounded border transition-colors shrink-0 cursor-pointer disabled:opacity-40 ${
                                  optImg
                                    ? 'bg-pink-50 border-pink-200 text-pink-700 hover:bg-pink-100'
                                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                }`}
                              >
                                <ImagePlus className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {optImg && (
                              <div className="relative flex items-center justify-center bg-slate-50 border border-slate-200 rounded p-1.5 h-20">
                                <img
                                  src={optImg}
                                  alt={`Option ${letters[optIdx]} preview`}
                                  className="max-h-full max-w-full object-contain"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleRemoveOptionImage(optIdx)}
                                  title="Remove option photo"
                                  className="absolute top-1 right-1 p-0.5 bg-white/90 hover:bg-red-50 text-red-600 border border-slate-200 rounded shadow-xs cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {activeQ.optionImages?.some((img) => Boolean(img)) && (
                      <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs font-semibold text-slate-700">
                          Option Photo Height on Paper
                        </span>
                        <div className="flex items-center gap-2.5 flex-1 min-w-[180px] max-w-xs">
                          <input
                            type="range"
                            min={28}
                            max={96}
                            step={4}
                            value={activeQ.optionImageHeight ?? 44}
                            onChange={(e) =>
                              updateActiveQuestion((q) => ({
                                ...q,
                                optionImageHeight: Number(e.target.value),
                              }))
                            }
                            className="flex-1 accent-pink-700 cursor-pointer"
                          />
                          <span className="text-xs font-mono-tabular font-bold text-slate-900 w-10 text-right">
                            {activeQ.optionImageHeight ?? 44}px
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Prev / Next Navigation */}
                  {draftQuestions.length > 1 && (
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={selectedIndex === 0}
                        onClick={() => setSelectedIndex((i) => Math.max(0, i - 1))}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        Previous Question
                      </button>
                      <span className="text-xs font-mono-tabular text-slate-500">
                        {selectedIndex + 1} / {draftQuestions.length}
                      </span>
                      <button
                        type="button"
                        disabled={selectedIndex >= draftQuestions.length - 1}
                        onClick={() =>
                          setSelectedIndex((i) =>
                            Math.min(draftQuestions.length - 1, i + 1)
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded disabled:opacity-40 cursor-pointer"
                      >
                        Next Question
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {activeTab === 'header' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              {renderSscSubjectSelector(false)}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Exam Heading (Top Center)
                </label>
                <input
                  type="text"
                  value={draftMeta.examLabel}
                  onChange={(e) =>
                    setDraftMeta((p) => ({ ...p, examLabel: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Subject Name
                </label>
                <input
                  type="text"
                  value={draftMeta.subjectName}
                  onChange={(e) =>
                    setDraftMeta((p) => ({
                      ...p,
                      subjectName: e.target.value,
                      sscSubjectCode: '',
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Board Title (Optional Left Red Heading)
                </label>
                <input
                  type="text"
                  placeholder="e.g. চট্টগ্রাম বোর্ড (optional)"
                  value={draftMeta.boardTitle}
                  onChange={(e) =>
                    setDraftMeta((p) => ({ ...p, boardTitle: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Paper / Part Line (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. প্রথম পত্র"
                  value={draftMeta.paperLine}
                  onChange={(e) =>
                    setDraftMeta((p) => ({ ...p, paperLine: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Syllabus Line (Optional)
                </label>
                <input
                  type="text"
                  value={draftMeta.syllabusLine}
                  onChange={(e) =>
                    setDraftMeta((p) => ({ ...p, syllabusLine: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Set Code on Question Paper & OMR
                </label>
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md">
                  <button
                    type="button"
                    onClick={() => setDraftSetCode(null)}
                    className={`flex-1 py-1 text-xs font-medium rounded cursor-pointer ${
                      draftSetCode === null
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    None
                  </button>
                  {([0, 1, 2, 3] as OptionIndex[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setDraftSetCode(opt)}
                      className={`flex-1 py-1 text-xs font-bengali font-bold rounded cursor-pointer ${
                        draftSetCode === opt
                          ? 'bg-pink-700 text-white shadow-xs'
                          : 'text-slate-700'
                      }`}
                    >
                      {letters[opt]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Time
                  </label>
                  <input
                    type="text"
                    value={draftMeta.durationText}
                    onChange={(e) =>
                      setDraftMeta((p) => ({ ...p, durationText: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Full Marks
                  </label>
                  <input
                    type="text"
                    value={draftMeta.fullMarksText}
                    onChange={(e) =>
                      setDraftMeta((p) => ({ ...p, fullMarksText: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Top-Left Tag
                  </label>
                  <input
                    type="text"
                    value={draftMeta.topLeftTag}
                    onChange={(e) =>
                      setDraftMeta((p) => ({ ...p, topLeftTag: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Center Code
                  </label>
                  <input
                    type="text"
                    value={draftMeta.centerCode}
                    onChange={(e) =>
                      setDraftMeta((p) => ({ ...p, centerCode: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Serial / Year Code
                  </label>
                  <input
                    type="text"
                    value={draftMeta.yearCode}
                    onChange={(e) =>
                      setDraftMeta((p) => ({ ...p, yearCode: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Special Note (বিশেষ দ্রষ্টব্য)
                </label>
                <textarea
                  rows={3}
                  value={draftMeta.specialNote}
                  onChange={(e) =>
                    setDraftMeta((p) => ({ ...p, specialNote: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-bengali"
                />
              </div>
            </div>
          )}

          {activeTab === 'bulk' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex-1 min-w-[240px]">
                  {renderSscSubjectSelector(true)}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleLoadBanglaSample}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bengali font-semibold text-pink-800 bg-pink-50 hover:bg-pink-100 border border-pink-200 rounded cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    বাংলা নমুনা (১৫টি)
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadEnglishSample}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-pink-700" />
                    English Sample (12 Qs)
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Paste up to 50 MCQ questions in Bangla or English. Supports{' '}
                  <strong className="font-semibold text-slate-800">উদ্দীপক / Passage</strong>,{' '}
                  <strong className="font-semibold text-slate-800">i. ii. iii.</strong> statements, and{' '}
                  <strong className="font-semibold text-slate-800">উত্তর: গ / Ans: B / *</strong> keys.
                </p>
                <button
                  type="button"
                  onClick={() => setShowGuide((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-pink-700 hover:text-pink-800 cursor-pointer shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {showGuide ? 'Hide Format Example' : 'Show Format Example'}
                </button>
              </div>

              {showGuide && (
                <pre className="bg-slate-900 text-slate-100 rounded-md p-3.5 text-[11px] font-bengali leading-relaxed overflow-x-auto whitespace-pre-wrap">
                  {displayLang === 'bn' ? SAMPLE_FORMAT_GUIDE_BN : SAMPLE_FORMAT_GUIDE_EN}
                </pre>
              )}

              <textarea
                rows={11}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={
                  displayLang === 'bn'
                    ? 'এখানে প্রশ্নগুলো পেস্ট করুন...\n\n১। প্রশ্ন লিখুন?\n(ক) অপশন ১  (খ) অপশন ২\n(গ) অপশন ৩  (ঘ) অপশন ৪\nউত্তর: গ'
                    : 'Paste your MCQ questions here...\n\n1. Question text?\n(A) Option 1  (B) Option 2\n(C) Option 3  (D) Option 4\nAns: C'
                }
                className="w-full px-3.5 py-3 text-xs sm:text-[13px] font-bengali leading-relaxed border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600 focus:border-transparent"
              />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-md p-3 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                    <CheckCircle2
                      className={`w-4 h-4 ${
                        parsedBulk.questions.length > 0
                          ? 'text-emerald-600'
                          : 'text-slate-400'
                      }`}
                    />
                    {parsedBulk.questions.length} question
                    {parsedBulk.questions.length === 1 ? '' : 's'} detected
                  </span>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span className="text-slate-700 font-mono-tabular">
                    {detectedBulkAnswerCount} answer key
                    {detectedBulkAnswerCount === 1 ? '' : 's'} found
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncAnswers}
                      onChange={(e) => setSyncAnswers(e.target.checked)}
                      className="rounded border-slate-300 text-pink-700 focus:ring-pink-600"
                    />
                    Auto-fill Answer Key
                  </label>

                  {draftQuestions.length > 0 && (
                    <select
                      value={importMode}
                      onChange={(e) =>
                        setImportMode(e.target.value as 'replace' | 'append')
                      }
                      className="px-2 py-1 text-xs border border-slate-300 rounded bg-white text-slate-800"
                    >
                      <option value="replace">Replace existing</option>
                      <option value="append">Append after Q{draftQuestions.length}</option>
                    </select>
                  )}

                  {parsedBulk.questions.length > 0 && (
                    <button
                      type="button"
                      onClick={handleApplyParsedBulkToEditor}
                      className="px-2.5 py-1 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded cursor-pointer"
                    >
                      Load into Visual Editor
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
          {activeTab === 'settings' && (
            <div className="space-y-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Exam Details & Answer Key Settings
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Configure exam rules, timer, PIN lock, and quick answer keys. You can also click bubbles directly on the OMR sheet.
                  </p>
                </div>
                <span className="px-2.5 py-1 text-xs font-mono-tabular font-semibold bg-pink-50 text-pink-800 border border-pink-200 rounded">
                  {activeDraftKeyCount} / 50 keys set
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Exam / Subject Title
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. SSC Physics Model Test 01"
                    value={draftExamTitle}
                    onChange={(e) => setDraftExamTitle(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Key Setter Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Teacher / Mentor"
                    value={draftSetterName}
                    onChange={(e) => setDraftSetterName(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Secret Admin Password
                  </label>
                  <input
                    type="password"
                    maxLength={24}
                    placeholder="Default: admin1234 (or set custom)"
                    value={draftLockPin}
                    onChange={(e) => setDraftLockPin(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Expected Set Code
                  </label>
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md">
                    <button
                      type="button"
                      onClick={() => setDraftSetCode(null)}
                      className={`flex-1 py-1.5 text-xs font-medium rounded cursor-pointer ${
                        draftSetCode === null
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Any
                    </button>
                    {([0, 1, 2, 3] as OptionIndex[]).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setDraftSetCode(opt)}
                        className={`flex-1 py-1.5 text-xs font-bengali font-bold rounded cursor-pointer ${
                          draftSetCode === opt
                            ? 'bg-pink-700 text-white shadow-xs'
                            : 'text-slate-700'
                        }`}
                      >
                        {letters[opt]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Negative Marking
                  </label>
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md">
                    {[0, 0.25].map((neg) => (
                      <button
                        key={neg}
                        type="button"
                        onClick={() => setDraftNegativeMark(neg)}
                        className={`flex-1 py-1.5 text-xs font-mono-tabular font-medium rounded cursor-pointer ${
                          draftNegativeMark === neg
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        {neg === 0 ? 'None' : '-0.25'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Exam Timer
                  </label>
                  <div className="grid grid-cols-5 gap-1 bg-slate-100 p-1 rounded-md">
                    {[0, 15, 25, 30, 50].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setDraftDurationMinutes(mins)}
                        className={`py-1.5 text-xs font-mono-tabular font-medium rounded cursor-pointer ${
                          draftDurationMinutes === mins
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        {mins === 0 ? 'Off' : `${mins}m`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={draftShowAnswerMarks}
                    onChange={(e) => setDraftShowAnswerMarks(e.target.checked)}
                    className="rounded border-slate-300 text-pink-700 focus:ring-pink-600"
                  />
                  <span>Mark right answers on Question Paper preview & downloads</span>
                </label>
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-800">
                    Quick Bulk Key Paste
                  </label>
                  <button
                    type="button"
                    onClick={handleLoadSampleKeyInModal}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-pink-700 hover:text-pink-800 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Load 25-Q Demo Key
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={quickKeyText}
                  onChange={(e) => {
                    setQuickKeyText(e.target.value);
                    if (quickKeyMessage) setQuickKeyMessage(null);
                  }}
                  placeholder="Paste e.g.: ক খ গ ঘ / A B C D or 1:ক 2:খ"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleBulkQuickKeyParse}
                    disabled={!quickKeyText.trim()}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-md hover:bg-slate-900 disabled:opacity-40 cursor-pointer"
                  >
                    Fill Key Bubbles
                  </button>
                  <button
                    type="button"
                    onClick={handleClearKeyInModal}
                    disabled={activeDraftKeyCount === 0}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Answer Key
                  </button>
                </div>
                {quickKeyMessage && (
                  <p className="text-xs text-emerald-700 font-medium">{quickKeyMessage}</p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
          <div>
            {(currentQuestions.length > 0 || draftQuestions.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  onClearQuestions();
                  setDraftQuestions([]);
                  setBulkText('');
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Question Paper
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isTranslating}
              className="px-4 py-2 text-xs font-semibold text-white rounded-md disabled:opacity-40 cursor-pointer transition-colors"
              style={{ backgroundColor: '#D11479' }}
            >
              Save & Apply to Paper
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
