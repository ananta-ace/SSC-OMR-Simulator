import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCopy,
  Clock,
  Download,
  Eye,
  FilePlus2,
  Home,
  KeyRound,
  Languages,
  Loader2,
  Lock,
  LogOut,
  Maximize2,
  Pencil,
  Play,
  Printer,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  XCircle,
} from 'lucide-react';
import {
  BIG_CIRCLE_FILL_MS,
  OmrSheet,
  SMALL_CIRCLE_FILL_MS,
} from './components/OmrSheet';
import {
  EditorTab,
  QuestionEditorModal,
} from './components/QuestionEditorModal';
import {
  QuestionPaperLayoutMode,
  QuestionPaperSheet,
} from './components/QuestionPaperSheet';
import {
  AppMode,
  EvaluationResult,
  ExamKeyConfig,
  OmrLanguage,
  OmrMetadataState,
  OptionIndex,
  STORAGE_KEY_SAVED_CONFIG,
  STORAGE_KEY_SAVED_LANG,
  createEmptyKeyConfig,
  createEmptyMetadata,
  decodeSharePayloadFromParam,
  encodeKeyConfigToShareParam,
  evaluateOmr,
  getOptionLetters,
  normalizeDigitInput,
  toLocalizedNumber,
} from './utils/omr';
import { downloadOmrSheetPdf, downloadOmrSheetPng } from './utils/omrExport';
import {
  BoardQuestion,
  QuestionPaperMeta,
  QuestionPaperState,
  STORAGE_KEY_SAVED_PAPER,
  applySscSubjectToMeta,
  createDefaultQuestionPaperMeta,
  createEmptyQuestionPaper,
  generateFourQuestionSets,
  getSampleBanglaBoardPaper,
  getSampleEnglishBoardPaper,
} from './utils/questionPaper';
import {
  downloadAllFourSetsPdf,
  downloadQuestionPaperPdf,
  downloadQuestionPaperPngs,
} from './utils/questionPaperExport';
import { paginateQuestionsToBoardPages } from './utils/questionPaperLayout';
import {
  detectQuestionsLanguage,
  translatePaperViaApi,
} from './utils/questionTranslator';
import {
  SSC_GROUP_LABELS,
  SSC_SUBJECTS,
  SscGroup,
  formatSscSubjectOptionLabel,
} from './utils/sscSubjects';

const SSC_GROUP_ORDER: SscGroup[] = [
  'compulsory',
  'science',
  'business',
  'humanities',
  'elective',
];

type SheetView = 'home' | 'omr' | 'question' | 'split';

const PREP_DURATION_SECONDS = 120; // 2-minute OMR registration window before questions reveal
const DEFAULT_ADMIN_PASSWORD = 'admin1234';

function pickRandomSetCode(): OptionIndex {
  return Math.floor(Math.random() * 4) as OptionIndex;
}

function createFreshShuffleSeed(): number {
  return Math.floor(100000 + Math.random() * 899999);
}

function formatClock(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function getInitialState(): {
  mode: AppMode;
  examActive: boolean;
  keyConfig: ExamKeyConfig;
  questionPaper: QuestionPaperState;
  isFromSharedLink: boolean;
  lang: OmrLanguage;
  initialView: SheetView;
} {
  let savedLang: OmrLanguage | null = null;
  if (typeof window !== 'undefined') {
    try {
      const rawLang = localStorage.getItem(STORAGE_KEY_SAVED_LANG);
      if (rawLang === 'bn' || rawLang === 'en') {
        savedLang = rawLang;
      }
    } catch {
      // ignore storage errors
    }

    const hash = window.location.hash;
    if (hash && hash.includes('key=')) {
      const param = hash.split('key=')[1]?.split('&')[0];
      if (param) {
        const payload = decodeSharePayloadFromParam(param);
        if (payload && Object.keys(payload.keyConfig.answers).length > 0) {
          const resolvedLang = payload.keyConfig.lang ?? savedLang ?? 'bn';
          const qp = payload.questionPaper ?? createEmptyQuestionPaper(resolvedLang);
          return {
            mode: 'student',
            examActive: true,
            keyConfig: payload.keyConfig,
            questionPaper: qp,
            isFromSharedLink: true,
            lang: resolvedLang,
            initialView: qp.questions.length > 0 ? 'split' : 'omr',
          };
        }
      }
    }

    let restoredPaper: QuestionPaperState | null = null;
    try {
      const rawPaper = localStorage.getItem(STORAGE_KEY_SAVED_PAPER);
      if (rawPaper) {
        const parsedPaper = JSON.parse(rawPaper) as QuestionPaperState;
        if (parsedPaper && parsedPaper.meta && Array.isArray(parsedPaper.questions)) {
          restoredPaper = parsedPaper;
        }
      }
    } catch {
      // ignore invalid paper storage
    }

    let restoredConfig: ExamKeyConfig | null = null;
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SAVED_CONFIG);
      if (saved) {
        const parsed = JSON.parse(saved) as { mode?: AppMode; keyConfig?: ExamKeyConfig };
        if (parsed.keyConfig && Object.keys(parsed.keyConfig.answers).length > 0) {
          restoredConfig = parsed.keyConfig;
        }
      }
    } catch {
      // ignore invalid storage
    }

    const resolvedLang = savedLang ?? restoredConfig?.lang ?? 'bn';
    return {
      mode: 'student',
      examActive: false,
      keyConfig: restoredConfig ?? createEmptyKeyConfig(),
      questionPaper: restoredPaper ?? createEmptyQuestionPaper(resolvedLang),
      isFromSharedLink: false,
      lang: resolvedLang,
      initialView: 'home',
    };
  }

  const defaultLang = savedLang ?? 'bn';
  return {
    mode: 'student',
    examActive: false,
    keyConfig: createEmptyKeyConfig(),
    questionPaper: createEmptyQuestionPaper(defaultLang),
    isFromSharedLink: false,
    lang: defaultLang,
    initialView: 'home',
  };
}

export default function App() {
  const initial = useMemo(() => getInitialState(), []);

  const [lang, setLang] = useState<OmrLanguage>(initial.lang);
  const [isAdminPortal, setIsAdminPortal] = useState(false);
  const [examActive, setExamActive] = useState<boolean>(initial.examActive);
  const [isPracticeSession, setIsPracticeSession] = useState(false);
  const [mode, setMode] = useState<AppMode>(initial.mode);
  const [sheetView, setSheetView] = useState<SheetView>(initial.initialView);
  const [isFromSharedLink, setIsFromSharedLink] = useState<boolean>(initial.isFromSharedLink);
  const [keyConfig, setKeyConfig] = useState<ExamKeyConfig>(initial.keyConfig);
  const [questionPaper, setQuestionPaper] = useState<QuestionPaperState>(initial.questionPaper);
  const [setterMeta, setSetterMeta] = useState<OmrMetadataState>(() => createEmptyMetadata());

  const [studentAnswers, setStudentAnswers] = useState<Record<number, OptionIndex>>({});
  const [studentMeta, setStudentMeta] = useState<OmrMetadataState>(() => createEmptyMetadata());
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const [prepSecondsLeft, setPrepSecondsLeft] = useState<number | null>(() =>
    initial.examActive ? PREP_DURATION_SECONDS : null
  );
  const [secondsLeft, setSecondsLeft] = useState<number | null>(() =>
    initial.examActive && initial.keyConfig.durationMinutes > 0
      ? initial.keyConfig.durationMinutes * 60
      : null
  );
  const brandTapTimesRef = useRef<number[]>([]);

  const [previewSetCode, setPreviewSetCode] = useState<OptionIndex>(
    () => initial.keyConfig.expectedSetCode ?? 0
  );
  const [assignedStudentSet, setAssignedStudentSet] = useState<OptionIndex>(() =>
    initial.questionPaper.questions.length > 0
      ? pickRandomSetCode()
      : initial.keyConfig.expectedSetCode ?? 0
  );
  const [penFillingType, setPenFillingType] = useState<'big' | 'small' | null>(null);
  const penBusyTimeoutRef = useRef<number | null>(null);
  const penBusyUntilRef = useRef<number>(0);

  // Split view Question Paper pagination (animated horizontal Slide or vertical Scroll)
  const [splitPaperMode, setSplitPaperMode] = useState<'slide' | 'scroll'>('slide');
  const [questionPageIndex, setQuestionPageIndex] = useState(0);

  // Exam Lockdown & Anti-Tab-Switch Monitoring
  const [lockViolations, setLockViolations] = useState(0);
  const [lockWarningOpen, setLockWarningOpen] = useState(false);
  const [isFullscreenActive, setIsFullscreenActive] = useState(false);
  const lockGraceUntilRef = useRef<number>(0);
  const lastViolationAtRef = useRef<number>(0);

  const [editorModalOpen, setEditorModalOpen] = useState(false);
  const [editorInitialTab, setEditorInitialTab] = useState<EditorTab>('edit');
  const [editorQuestionNo, setEditorQuestionNo] = useState<number | null>(null);
  const [autoTranslateEnabled, setAutoTranslateEnabled] = useState(true);
  const [isTranslatingPaper, setIsTranslatingPaper] = useState(false);
  const [translationError, setTranslationError] = useState<string | null>(null);

  const paperCacheRef = useRef<{
    bn?: QuestionPaperState;
    en?: QuestionPaperState;
  }>({});
  const translationSeqRef = useRef(0);

  const [showQuestionAnswerMarks, setShowQuestionAnswerMarks] = useState(false);
  const [showResultDetails, setShowResultDetails] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (penBusyTimeoutRef.current !== null) {
        window.clearTimeout(penBusyTimeoutRef.current);
      }
    };
  }, []);

  const resetPenFillLock = useCallback(() => {
    penBusyUntilRef.current = 0;
    setPenFillingType(null);
    if (penBusyTimeoutRef.current !== null) {
      window.clearTimeout(penBusyTimeoutRef.current);
      penBusyTimeoutRef.current = null;
    }
  }, []);

  const isLiveExam = !isAdminPortal && mode === 'student' && examActive;

  const beginPenFill = useCallback(
    (type: 'big' | 'small'): boolean => {
      if (!isLiveExam) return true;
      const now = Date.now();
      if (now < penBusyUntilRef.current) {
        return false;
      }
      const durationMs = type === 'big' ? BIG_CIRCLE_FILL_MS : SMALL_CIRCLE_FILL_MS;
      penBusyUntilRef.current = now + durationMs;
      setPenFillingType(type);
      if (penBusyTimeoutRef.current !== null) {
        window.clearTimeout(penBusyTimeoutRef.current);
      }
      penBusyTimeoutRef.current = window.setTimeout(() => {
        penBusyUntilRef.current = 0;
        setPenFillingType(null);
        penBusyTimeoutRef.current = null;
      }, durationMs);
      return true;
    },
    [isLiveExam]
  );

  const openQuestionEditor = useCallback(
    (tab: EditorTab = 'edit', questionNo: number | null = null) => {
      if (!isAdminPortal || mode !== 'setter') return;
      setEditorInitialTab(tab);
      setEditorQuestionNo(questionNo);
      setEditorModalOpen(true);
    },
    [isAdminPortal, mode]
  );

  const handleSecretBrandTap = useCallback(() => {
    if (isAdminPortal || examActive || mode === 'result' || sheetView !== 'home') {
      brandTapTimesRef.current = [];
      return;
    }
    const now = Date.now();
    const recent = brandTapTimesRef.current.filter((t) => now - t <= 2200);
    recent.push(now);
    if (recent.length >= 5) {
      brandTapTimesRef.current = [];
      setPinInput('');
      setPinError(null);
      setPinModalOpen(true);
    } else {
      brandTapTimesRef.current = recent;
    }
  }, [isAdminPortal, examActive, mode, sheetView]);

  // Responsive sheet scaling for single view and split view
  const sheetViewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState(720);

  useEffect(() => {
    const el = sheetViewportRef.current;
    if (!el) return;

    const updateWidth = () => {
      if (el.clientWidth > 0) {
        setViewportWidth(el.clientWidth);
      }
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [sheetView]);

  const singleSheetScale = viewportWidth < 720 ? viewportWidth / 720 : 1;
  const splitColWidth = viewportWidth >= 980 ? Math.floor((viewportWidth - 16) / 2) : viewportWidth;
  const splitSheetScale = splitColWidth < 720 ? splitColWidth / 720 : 1;

  // Persist language always; persist Admin's exam config & paper only inside Admin Portal
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SAVED_LANG, lang);
      if (isAdminPortal && !isPracticeSession && !isFromSharedLink) {
        localStorage.setItem(
          STORAGE_KEY_SAVED_CONFIG,
          JSON.stringify({
            mode: 'setter',
            keyConfig: { ...keyConfig, lang },
          })
        );
        localStorage.setItem(STORAGE_KEY_SAVED_PAPER, JSON.stringify(questionPaper));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [isAdminPortal, isPracticeSession, isFromSharedLink, keyConfig, lang, questionPaper]);

  const runPaperTranslation = useCallback(
    async (
      targetLang: OmrLanguage,
      sourcePaper: QuestionPaperState
    ): Promise<void> => {
      const seq = ++translationSeqRef.current;
      const sourceLang: OmrLanguage = targetLang === 'bn' ? 'en' : 'bn';
      paperCacheRef.current[sourceLang] = sourcePaper;

      setIsTranslatingPaper(true);
      setTranslationError(null);
      try {
        const res = await translatePaperViaApi({
          targetLang,
          questions: sourcePaper.questions,
          meta: sourcePaper.meta,
        });
        if (seq !== translationSeqRef.current) return;

        const nextPaper: QuestionPaperState = {
          meta: res.meta
            ? ({ ...sourcePaper.meta, ...res.meta } as QuestionPaperMeta)
            : sourcePaper.meta,
          questions: res.questions,
          shuffleSeed: sourcePaper.shuffleSeed,
        };
        paperCacheRef.current[targetLang] = nextPaper;
        setQuestionPaper(nextPaper);
      } catch (err) {
        if (seq !== translationSeqRef.current) return;
        setTranslationError(
          err instanceof Error ? err.message : 'Failed to translate questions.'
        );
      } finally {
        if (seq === translationSeqRef.current) {
          setIsTranslatingPaper(false);
        }
      }
    },
    []
  );

  const handleChangeLang = useCallback(
    (nextLang: OmrLanguage) => {
      setLang(nextLang);
      setKeyConfig((prev) => ({ ...prev, lang: nextLang }));
      setTranslationError(null);

      if (questionPaper.questions.length === 0) {
        translationSeqRef.current++;
        setIsTranslatingPaper(false);
        setQuestionPaper((prev) => {
          const freshMeta = createDefaultQuestionPaperMeta(nextLang);
          return {
            ...prev,
            meta: prev.meta.sscSubjectCode
              ? applySscSubjectToMeta(freshMeta, prev.meta.sscSubjectCode, nextLang)
              : freshMeta,
          };
        });
      } else if (autoTranslateEnabled) {
        const detected = detectQuestionsLanguage(
          questionPaper.questions,
          questionPaper.meta
        );
        const cached = paperCacheRef.current[nextLang];
        if (
          cached &&
          cached.questions.length === questionPaper.questions.length &&
          (!detected || detected !== nextLang)
        ) {
          translationSeqRef.current++;
          setIsTranslatingPaper(false);
          setQuestionPaper(cached);
        } else if (detected && detected !== nextLang) {
          void runPaperTranslation(nextLang, questionPaper);
        } else if (questionPaper.meta.sscSubjectCode) {
          setQuestionPaper((prev) => ({
            ...prev,
            meta: applySscSubjectToMeta(
              prev.meta,
              prev.meta.sscSubjectCode!,
              nextLang
            ),
          }));
        }
      } else if (questionPaper.meta.sscSubjectCode) {
        setQuestionPaper((prev) => ({
          ...prev,
          meta: applySscSubjectToMeta(
            prev.meta,
            prev.meta.sscSubjectCode!,
            nextLang
          ),
        }));
      }

      if (mode === 'result') {
        const keyToGrade =
          questionPaper.questions.length > 0
            ? {
                ...keyConfig,
                answers: generateFourQuestionSets(
                  questionPaper.questions,
                  keyConfig.answers,
                  nextLang,
                  questionPaper.shuffleSeed ?? 104729
                )[assignedStudentSet].answers,
                expectedSetCode: assignedStudentSet,
              }
            : keyConfig;
        setEvaluation(
          evaluateOmr(
            keyToGrade,
            studentAnswers,
            studentMeta,
            nextLang,
            evaluation?.expelledReason === 'tab_switch'
              ? { expelledReason: 'tab_switch' }
              : undefined
          )
        );
      }
    },
    [
      mode,
      keyConfig,
      studentAnswers,
      studentMeta,
      questionPaper,
      autoTranslateEnabled,
      runPaperTranslation,
      assignedStudentSet,
      evaluation?.expelledReason,
    ]
  );

  const hasQuestions = questionPaper.questions.length > 0;

  const fourSets = useMemo(
    () =>
      generateFourQuestionSets(
        questionPaper.questions,
        keyConfig.answers,
        lang,
        questionPaper.shuffleSeed ?? 104729
      ),
    [questionPaper.questions, keyConfig.answers, lang, questionPaper.shuffleSeed]
  );

  const activeStudentKeyConfig = useMemo<ExamKeyConfig>(() => {
    if (!hasQuestions) return keyConfig;
    const assigned = fourSets[assignedStudentSet];
    return {
      ...keyConfig,
      answers: assigned.answers,
      expectedSetCode: assignedStudentSet,
    };
  }, [hasQuestions, keyConfig, fourSets, assignedStudentSet]);

  const isPrepActive =
    isLiveExam && prepSecondsLeft !== null && prepSecondsLeft > 0;

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    if (Object.keys(keyConfig.answers).length === 0) return '';
    const encoded = encodeKeyConfigToShareParam(
      { ...keyConfig, lang },
      questionPaper.questions.length > 0 ? questionPaper : undefined
    );
    return `${window.location.origin}${window.location.pathname}#key=${encoded}`;
  }, [keyConfig, lang, questionPaper]);

  const enterExamFullscreen = useCallback(() => {
    lockGraceUntilRef.current = Date.now() + 900;
    try {
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) {
        void el.requestFullscreen().catch(() => {
          // ignore fullscreen rejection inside sandboxed frames
        });
      }
    } catch {
      // ignore
    }
  }, []);

  const exitExamFullscreen = useCallback(() => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {
          // ignore
        });
      }
    } catch {
      // ignore
    }
  }, []);

  const handleSubmitExam = useCallback(() => {
    resetPenFillLock();
    setLockWarningOpen(false);
    exitExamFullscreen();
    const res = evaluateOmr(activeStudentKeyConfig, studentAnswers, studentMeta, lang);
    setEvaluation(res);
    setExamActive(false);
    setMode('result');
    setPrepSecondsLeft(null);
    setSecondsLeft(null);
  }, [activeStudentKeyConfig, studentAnswers, studentMeta, lang, resetPenFillLock, exitExamFullscreen]);

  const handleExpelExam = useCallback(
    (reason: 'tab_switch') => {
      resetPenFillLock();
      setLockWarningOpen(false);
      exitExamFullscreen();
      const res = evaluateOmr(
        activeStudentKeyConfig,
        studentAnswers,
        studentMeta,
        lang,
        { expelledReason: reason }
      );
      setEvaluation(res);
      setExamActive(false);
      setMode('result');
      setPrepSecondsLeft(null);
      setSecondsLeft(null);
    },
    [activeStudentKeyConfig, studentAnswers, studentMeta, lang, resetPenFillLock, exitExamFullscreen]
  );

  // Track Fullscreen status
  useEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreenActive(Boolean(document.fullscreenElement));
    };
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  // Exam Lock System: prevent leaving tab/window to search externally, block copy/contextmenu/shortcuts
  useEffect(() => {
    if (!isLiveExam) {
      setLockWarningOpen(false);
      return;
    }

    const recordLeaveViolation = () => {
      const now = Date.now();
      if (now < lockGraceUntilRef.current) return;
      if (now - lastViolationAtRef.current < 1200) return;
      lastViolationAtRef.current = now;

      setLockViolations((prev) => {
        const nextCount = prev + 1;
        if (nextCount >= 2) {
          handleExpelExam('tab_switch');
        } else {
          setLockWarningOpen(true);
        }
        return nextCount;
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        recordLeaveViolation();
      }
    };

    const onWindowBlur = () => {
      recordLeaveViolation();
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onCopyCut = (e: ClipboardEvent) => {
      e.preventDefault();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (
        key === 'f12' ||
        ((e.ctrlKey || e.metaKey) &&
          ['c', 'x', 'u', 's', 'f', 'p', 't', 'n', 'w'].includes(key)) ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c'].includes(key))
      ) {
        e.preventDefault();
      }
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('copy', onCopyCut);
    document.addEventListener('cut', onCopyCut);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('copy', onCopyCut);
      document.removeEventListener('cut', onCopyCut);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [isLiveExam, handleExpelExam]);

  // 2-minute OMR registration countdown timer in student mode
  useEffect(() => {
    if (!isLiveExam || prepSecondsLeft === null) return;
    if (prepSecondsLeft <= 0) {
      if (hasQuestions) {
        setAssignedStudentSet(pickRandomSetCode());
      }
      setQuestionPageIndex(0);
      setPrepSecondsLeft(null);
      return;
    }
    const timer = window.setInterval(() => {
      setPrepSecondsLeft((prev) => (prev !== null && prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isLiveExam, prepSecondsLeft, hasQuestions]);

  // Main exam countdown timer in student mode (starts after 2-minute prep finishes)
  useEffect(() => {
    if (!isLiveExam || isPrepActive || secondsLeft === null) return;
    if (secondsLeft <= 0) {
      handleSubmitExam();
      return;
    }
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev !== null && prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isLiveExam, isPrepActive, secondsLeft, handleSubmitExam]);

  const handleToggleQuestionBubble = (qNo: number, option: OptionIndex) => {
    if (isAdminPortal && mode === 'setter') {
      const baseQNo = hasQuestions
        ? fourSets[previewSetCode].originMap[qNo] ?? qNo
        : qNo;
      setKeyConfig((prev) => {
        const nextAnswers = { ...prev.answers };
        if (nextAnswers[baseQNo] === option) {
          delete nextAnswers[baseQNo];
        } else {
          nextAnswers[baseQNo] = option;
        }
        return { ...prev, answers: nextAnswers };
      });
    } else if (isLiveExam) {
      if (isPrepActive || lockWarningOpen) return;
      // Ballpoint pen rule: once an MCQ answer is tapped, it cannot be changed or erased
      if (studentAnswers[qNo] !== undefined) return;
      if (Date.now() < penBusyUntilRef.current) return;
      if (!beginPenFill('big')) return;
      setStudentAnswers((prev) => ({
        ...prev,
        [qNo]: option,
      }));
    } else if (!isAdminPortal && mode === 'student' && !examActive) {
      // Blank OMR preview interaction before starting test
      setStudentAnswers((prev) => {
        const next = { ...prev };
        if (next[qNo] === option) {
          delete next[qNo];
        } else {
          next[qNo] = option;
        }
        return next;
      });
    }
  };

  const activeMeta =
    mode === 'setter'
      ? hasQuestions
        ? { ...setterMeta, setCode: previewSetCode }
        : setterMeta
      : studentMeta;
  const setActiveMeta = mode === 'setter' ? setSetterMeta : setStudentMeta;

  const handleUpdateRollDigit = (colIndex: number, digit: number | null) => {
    if (isLiveExam) {
      if (Date.now() < penBusyUntilRef.current) return;
      if (digit !== null && !beginPenFill('small')) return;
    }
    setActiveMeta((prev) => {
      const roll = [...prev.roll];
      roll[colIndex] = digit;
      return { ...prev, roll };
    });
  };

  const handleUpdateRegDigit = (colIndex: number, digit: number | null) => {
    if (isLiveExam) {
      if (Date.now() < penBusyUntilRef.current) return;
      if (digit !== null && !beginPenFill('small')) return;
    }
    setActiveMeta((prev) => {
      const registration = [...prev.registration];
      registration[colIndex] = digit;
      return { ...prev, registration };
    });
  };

  const handleUpdateSubjectDigit = (colIndex: number, digit: number | null) => {
    if (isLiveExam) {
      if (Date.now() < penBusyUntilRef.current) return;
      if (digit !== null && !beginPenFill('small')) return;
    }
    setActiveMeta((prev) => {
      const subjectCode = [...prev.subjectCode];
      subjectCode[colIndex] = digit;
      return { ...prev, subjectCode };
    });
    if (isAdminPortal && mode === 'setter') {
      setKeyConfig((prev) => {
        const expectedSubjectCode = [...prev.expectedSubjectCode];
        expectedSubjectCode[colIndex] = digit;
        return { ...prev, expectedSubjectCode };
      });
    }
  };

  const handleUpdateSetCode = (opt: OptionIndex | null) => {
    if (isLiveExam) {
      if (isPrepActive) return;
      if (Date.now() < penBusyUntilRef.current) return;
      if (opt !== null && !beginPenFill('small')) return;
    }
    setActiveMeta((prev) => ({ ...prev, setCode: opt }));
    if (isAdminPortal && mode === 'setter') {
      if (opt !== null) {
        setPreviewSetCode(opt);
      }
      setKeyConfig((prev) => ({ ...prev, expectedSetCode: opt }));
    }
  };

  const handleUpdateYearTail = (idx: 0 | 1, val: string) => {
    const clean = normalizeDigitInput(val);
    setActiveMeta((prev) => {
      const yearTail: [string, string] = [...prev.yearTail] as [string, string];
      yearTail[idx] = clean;
      return { ...prev, yearTail };
    });
  };

  const handleUpdateInvigilatorSign = (val: string) => {
    setActiveMeta((prev) => ({ ...prev, invigilatorSign: val }));
  };

  const handleLockAndStartStudent = () => {
    resetPenFillLock();
    brandTapTimesRef.current = [];
    setEditorModalOpen(false);
    setPinModalOpen(false);
    setIsAdminPortal(false);
    setLockViolations(0);
    setLockWarningOpen(false);
    setQuestionPageIndex(0);
    setStudentAnswers({});
    setStudentMeta(() => {
      const fresh = createEmptyMetadata();
      fresh.yearTail = setterMeta.yearTail;
      return fresh;
    });
    setEvaluation(null);
    setShowQuestionAnswerMarks(false);
    setAssignedStudentSet(
      hasQuestions ? pickRandomSetCode() : keyConfig.expectedSetCode ?? 0
    );
    setPrepSecondsLeft(PREP_DURATION_SECONDS);
    setSecondsLeft(keyConfig.durationMinutes > 0 ? keyConfig.durationMinutes * 60 : null);
    setExamActive(true);
    setMode('student');
    enterExamFullscreen();
    setSheetView(questionPaper.questions.length > 0 ? 'split' : 'omr');
  };

  const handleStartPublicExam = () => {
    const adminConfiguredCount = Object.keys(keyConfig.answers).length;
    if (adminConfiguredCount > 0) {
      setIsPracticeSession(false);
      handleLockAndStartStudent();
      return;
    }

    // No custom exam saved by Admin yet -> launch in-memory SSC sample practice test
    const sample =
      lang === 'bn' ? getSampleBanglaBoardPaper() : getSampleEnglishBoardPaper();
    const nextKey: ExamKeyConfig = {
      ...createEmptyKeyConfig(),
      lang,
      examTitle: sample.paper.meta.subjectName,
      expectedSetCode: sample.setCode,
      expectedSubjectCode: [...sample.subjectCode],
      answers: { ...sample.answers },
      durationMinutes: 15,
    };
    const nextPaper: QuestionPaperState = {
      ...sample.paper,
      shuffleSeed: createFreshShuffleSeed(),
    };

    resetPenFillLock();
    brandTapTimesRef.current = [];
    setEditorModalOpen(false);
    setPinModalOpen(false);
    setIsAdminPortal(false);
    setIsPracticeSession(true);
    setKeyConfig(nextKey);
    setQuestionPaper(nextPaper);
    setLockViolations(0);
    setLockWarningOpen(false);
    setQuestionPageIndex(0);
    setStudentAnswers({});
    setStudentMeta(createEmptyMetadata());
    setEvaluation(null);
    setShowQuestionAnswerMarks(false);
    setAssignedStudentSet(pickRandomSetCode());
    setPrepSecondsLeft(PREP_DURATION_SECONDS);
    setSecondsLeft(15 * 60);
    setExamActive(true);
    setMode('student');
    enterExamFullscreen();
    setSheetView('split');
  };

  const restoreAdminSavedDataFromStorage = useCallback(() => {
    let savedPaper: QuestionPaperState | null = null;
    let savedConfig: ExamKeyConfig | null = null;
    try {
      const rawPaper = localStorage.getItem(STORAGE_KEY_SAVED_PAPER);
      if (rawPaper) {
        const parsedPaper = JSON.parse(rawPaper) as QuestionPaperState;
        if (parsedPaper && parsedPaper.meta && Array.isArray(parsedPaper.questions)) {
          savedPaper = parsedPaper;
        }
      }
      const rawConfig = localStorage.getItem(STORAGE_KEY_SAVED_CONFIG);
      if (rawConfig) {
        const parsed = JSON.parse(rawConfig) as { keyConfig?: ExamKeyConfig };
        if (parsed.keyConfig) {
          savedConfig = parsed.keyConfig;
        }
      }
    } catch {
      // ignore storage errors
    }
    setKeyConfig(savedConfig ?? createEmptyKeyConfig());
    setQuestionPaper(savedPaper ?? createEmptyQuestionPaper(lang));
  }, [lang]);

  const handleExitToHome = () => {
    resetPenFillLock();
    brandTapTimesRef.current = [];
    setEditorModalOpen(false);
    setPinModalOpen(false);
    setLockViolations(0);
    setLockWarningOpen(false);
    exitExamFullscreen();
    if (isPracticeSession) {
      setIsPracticeSession(false);
      restoreAdminSavedDataFromStorage();
    }
    setIsAdminPortal(false);
    setExamActive(false);
    setEvaluation(null);
    setShowQuestionAnswerMarks(false);
    setStudentAnswers({});
    setStudentMeta(createEmptyMetadata());
    setPrepSecondsLeft(null);
    setSecondsLeft(null);
    setMode('student');
    setSheetView('home');
  };

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      const input = document.createElement('input');
      input.value = shareUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const handleClearStudentMetadata = () => {
    resetPenFillLock();
    setStudentMeta((prev) => {
      const fresh = createEmptyMetadata();
      fresh.yearTail = prev.yearTail;
      return fresh;
    });
  };

  const handleRetakeExam = () => {
    resetPenFillLock();
    brandTapTimesRef.current = [];
    setEditorModalOpen(false);
    setPinModalOpen(false);
    setIsAdminPortal(false);
    setLockViolations(0);
    setLockWarningOpen(false);
    setQuestionPageIndex(0);
    setStudentAnswers({});
    setStudentMeta((prev) => ({
      ...prev,
      setCode: null,
    }));
    setEvaluation(null);
    setShowQuestionAnswerMarks(false);
    setAssignedStudentSet(
      hasQuestions ? pickRandomSetCode() : keyConfig.expectedSetCode ?? 0
    );
    setPrepSecondsLeft(PREP_DURATION_SECONDS);
    setSecondsLeft(keyConfig.durationMinutes > 0 ? keyConfig.durationMinutes * 60 : null);
    setExamActive(true);
    setMode('student');
    enterExamFullscreen();
    setSheetView(questionPaper.questions.length > 0 ? 'split' : 'omr');
  };

  const handleVerifyPin = (e: React.FormEvent) => {
    e.preventDefault();
    const expectedPassword = keyConfig.lockPin.trim() || DEFAULT_ADMIN_PASSWORD;
    if (pinInput.trim() === expectedPassword) {
      resetPenFillLock();
      brandTapTimesRef.current = [];
      setLockViolations(0);
      setLockWarningOpen(false);
      exitExamFullscreen();
      setPinModalOpen(false);
      if (window.location.hash.includes('key=')) {
        window.history.replaceState(null, '', window.location.pathname);
      }
      setIsFromSharedLink(false);
      setIsPracticeSession(false);
      setExamActive(false);
      setEvaluation(null);
      setIsAdminPortal(true);
      setMode('setter');
      setSheetView(questionPaper.questions.length > 0 ? 'question' : 'omr');
      setPrepSecondsLeft(null);
      setSecondsLeft(null);
    } else {
      setPinError('Incorrect Secret Code.');
    }
  };

  const handleApplyBulkQuestions = ({
    questions,
    detectedAnswers,
    syncAnswers,
    meta,
    subjectCode,
    setCode,
    switchToLang,
    keySettings,
    showQuestionAnswerMarks: nextShowAnswerMarks,
  }: {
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
  }) => {
    const nextSeed = questionPaper.shuffleSeed ?? createFreshShuffleSeed();
    const nextPaper: QuestionPaperState = { meta, questions, shuffleSeed: nextSeed };
    setQuestionPaper(nextPaper);
    setTranslationError(null);

    if (setCode !== undefined && setCode !== null) {
      setPreviewSetCode(setCode);
    }

    const detectedLang = detectQuestionsLanguage(questions, meta);
    const targetAppLang = switchToLang ?? lang;
    const effectiveLang = switchToLang ?? detectedLang ?? lang;
    paperCacheRef.current = {
      [effectiveLang]: nextPaper,
    };

    if (switchToLang && switchToLang !== lang) {
      setLang(switchToLang);
    }

    if (nextShowAnswerMarks !== undefined) {
      setShowQuestionAnswerMarks(nextShowAnswerMarks);
    }

    setKeyConfig((prev) => ({
      ...prev,
      lang: switchToLang ?? prev.lang,
      examTitle: keySettings ? keySettings.examTitle : prev.examTitle || meta.subjectName,
      setterName: keySettings ? keySettings.setterName : prev.setterName,
      lockPin: keySettings ? keySettings.lockPin : prev.lockPin,
      negativeMark: keySettings ? keySettings.negativeMark : prev.negativeMark,
      durationMinutes: keySettings ? keySettings.durationMinutes : prev.durationMinutes,
      answers: syncAnswers ? detectedAnswers : prev.answers,
      expectedSubjectCode: subjectCode ?? prev.expectedSubjectCode,
      expectedSetCode: setCode !== undefined ? setCode : prev.expectedSetCode,
    }));

    if (subjectCode || setCode !== undefined) {
      setSetterMeta((prev) => ({
        ...prev,
        subjectCode: subjectCode ? [...subjectCode] : prev.subjectCode,
        setCode: setCode !== undefined ? setCode : prev.setCode,
      }));
    }

    if (questions.length > 0 && sheetView === 'omr') {
      setSheetView('question');
    }

    if (
      !switchToLang &&
      autoTranslateEnabled &&
      questions.length > 0 &&
      detectedLang &&
      detectedLang !== targetAppLang
    ) {
      void runPaperTranslation(targetAppLang, nextPaper);
    }
  };

  const handleLoadSamplePaper = () => {
    const sample =
      lang === 'bn' ? getSampleBanglaBoardPaper() : getSampleEnglishBoardPaper();
    handleApplyBulkQuestions({
      questions: sample.paper.questions,
      detectedAnswers: sample.answers,
      syncAnswers: true,
      meta: sample.paper.meta,
      subjectCode: sample.subjectCode,
      setCode: sample.setCode,
    });
  };

  const handleClearQuestions = () => {
    paperCacheRef.current = {};
    translationSeqRef.current++;
    setIsTranslatingPaper(false);
    setTranslationError(null);
    setQuestionPaper(createEmptyQuestionPaper(lang));
    setShowQuestionAnswerMarks(false);
  };

  const handleSelectQuestionSubject = (code: string) => {
    setQuestionPaper((prev) => {
      const nextMeta = applySscSubjectToMeta(prev.meta, code, lang);
      if (nextMeta.subjectCodeDigits && mode === 'setter') {
        setKeyConfig((kc) => ({
          ...kc,
          expectedSubjectCode: [...nextMeta.subjectCodeDigits!],
          examTitle: nextMeta.subjectName
            ? nextMeta.paperLine
              ? `${nextMeta.subjectName} — ${nextMeta.paperLine}`
              : nextMeta.subjectName
            : kc.examTitle,
        }));
      }
      const nextPaper = { ...prev, meta: nextMeta };
      paperCacheRef.current = { [lang]: nextPaper };
      return nextPaper;
    });
  };

  const handleReshuffleSets = () => {
    const freshSeed = createFreshShuffleSeed();
    setQuestionPaper((prev) => {
      const next = { ...prev, shuffleSeed: freshSeed };
      if (paperCacheRef.current[lang]) {
        paperCacheRef.current[lang] = {
          ...paperCacheRef.current[lang]!,
          shuffleSeed: freshSeed,
        };
      }
      const otherLang: OmrLanguage = lang === 'bn' ? 'en' : 'bn';
      if (paperCacheRef.current[otherLang]) {
        paperCacheRef.current[otherLang] = {
          ...paperCacheRef.current[otherLang]!,
          shuffleSeed: freshSeed,
        };
      }
      return next;
    });
  };

  const activeSetCodeForDisplay: OptionIndex =
    mode === 'setter' ? previewSetCode : assignedStudentSet;
  const activeDisplaySet = fourSets[activeSetCodeForDisplay];
  const displayedQuestions = hasQuestions
    ? activeDisplaySet.questions
    : questionPaper.questions;
  const displayedKeyAnswers =
    mode === 'setter'
      ? hasQuestions
        ? activeDisplaySet.answers
        : keyConfig.answers
      : activeStudentKeyConfig.answers;

  const activeQuestionNumbers = useMemo(
    () =>
      Object.keys(displayedKeyAnswers)
        .map(Number)
        .filter((n) => n >= 1 && n <= 50)
        .sort((a, b) => a - b),
    [displayedKeyAnswers]
  );
  const activeKeyCount = activeQuestionNumbers.length;
  const studentAnsweredCount = activeQuestionNumbers.filter(
    (q) => studentAnswers[q] !== undefined
  ).length;
  const sheetAnswersToRender =
    mode === 'setter' ? displayedKeyAnswers : studentAnswers;
  const sheetCorrectToRender =
    mode === 'result' ? activeStudentKeyConfig.answers : undefined;
  const letters = getOptionLetters(lang);

  const paperSubjectCode =
    questionPaper.meta.subjectCodeDigits &&
    questionPaper.meta.subjectCodeDigits.some((d) => d !== null)
      ? questionPaper.meta.subjectCodeDigits
      : mode === 'setter'
      ? activeMeta.subjectCode
      : studentMeta.subjectCode.some((d) => d !== null)
      ? studentMeta.subjectCode
      : keyConfig.expectedSubjectCode;

  const paperSetCode: OptionIndex | null =
    mode === 'setter'
      ? hasQuestions
        ? previewSetCode
        : activeMeta.setCode
      : hasQuestions
      ? assignedStudentSet
      : studentMeta.setCode !== null
      ? studentMeta.setCode
      : keyConfig.expectedSetCode;

  const questionPageCount = useMemo(
    () => paginateQuestionsToBoardPages(displayedQuestions, lang).length,
    [displayedQuestions, lang]
  );

  const handleDownloadSheet = async () => {
    const safeTitle = (keyConfig.examTitle || 'SSC_OMR_Sheet')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    const langTag = lang === 'bn' ? '_BN' : '_EN';
    const suffix = mode === 'result' ? '_Evaluated' : mode === 'setter' ? '_Key' : '';
    await downloadOmrSheetPng({
      lang,
      mode,
      answers: sheetAnswersToRender,
      correctAnswers: sheetCorrectToRender,
      metadata: activeMeta,
      evaluation,
      filename: `${safeTitle || 'SSC_OMR_Sheet'}${langTag}${suffix}.png`,
    });
  };

  const handleDownloadOmrPdf = async () => {
    const safeTitle = (keyConfig.examTitle || 'SSC_OMR_Sheet')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    const langTag = lang === 'bn' ? '_BN' : '_EN';
    const suffix = mode === 'result' ? '_Evaluated' : mode === 'setter' ? '_Key' : '';
    await downloadOmrSheetPdf({
      lang,
      mode,
      answers: sheetAnswersToRender,
      correctAnswers: sheetCorrectToRender,
      metadata: activeMeta,
      evaluation,
      filename: `${safeTitle || 'SSC_OMR_Sheet'}${langTag}${suffix}.pdf`,
    });
  };

  const handleDownloadQuestionPaper = async () => {
    if (isPrepActive) return;
    const safeTitle = (
      questionPaper.meta.subjectName ||
      keyConfig.examTitle ||
      'SSC_Question_Paper'
    )
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    const langTag = lang === 'bn' ? '_BN' : '_EN';
    const setTag =
      paperSetCode !== null ? `_Set_${['A', 'B', 'C', 'D'][paperSetCode]}` : '';
    await downloadQuestionPaperPngs({
      lang,
      meta: questionPaper.meta,
      questions: displayedQuestions,
      subjectCode: paperSubjectCode,
      setCode: paperSetCode,
      correctAnswers: displayedKeyAnswers,
      showAnswerMarks: mode !== 'student' && showQuestionAnswerMarks,
      filenamePrefix: `${safeTitle || 'SSC_Question_Paper'}${langTag}${setTag}_Questions`,
    });
  };

  const handleDownloadQuestionPaperPdf = async () => {
    if (isPrepActive) return;
    const safeTitle = (
      questionPaper.meta.subjectName ||
      keyConfig.examTitle ||
      'SSC_Question_Paper'
    )
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    const langTag = lang === 'bn' ? '_BN' : '_EN';
    const setTag =
      paperSetCode !== null ? `_Set_${['A', 'B', 'C', 'D'][paperSetCode]}` : '';
    await downloadQuestionPaperPdf({
      lang,
      meta: questionPaper.meta,
      questions: displayedQuestions,
      subjectCode: paperSubjectCode,
      setCode: paperSetCode,
      correctAnswers: displayedKeyAnswers,
      showAnswerMarks: mode !== 'student' && showQuestionAnswerMarks,
      filenamePrefix: `${safeTitle || 'SSC_Question_Paper'}${langTag}${setTag}_Questions`,
    });
  };

  const handleDownloadAllFourSetsPdf = async () => {
    if (!hasQuestions || mode !== 'setter') return;
    const safeTitle = (
      questionPaper.meta.subjectName ||
      keyConfig.examTitle ||
      'SSC_Question_Paper'
    )
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    const langTag = lang === 'bn' ? '_BN' : '_EN';
    await downloadAllFourSetsPdf({
      lang,
      meta: questionPaper.meta,
      sets: fourSets,
      subjectCode: paperSubjectCode,
      showAnswerMarks: showQuestionAnswerMarks,
      filenamePrefix: `${safeTitle || 'SSC_Question_Paper'}${langTag}_All_4_Sets`,
    });
  };

  const currentScale = sheetView === 'split' ? splitSheetScale : singleSheetScale;
  const clampedPageIndex = Math.max(0, Math.min(questionPageIndex, questionPageCount - 1));
  const activePaperLayoutMode: QuestionPaperLayoutMode =
    sheetView === 'split' ? splitPaperMode : 'stack';
  const questionTotalHeight =
    isPrepActive || sheetView === 'split'
      ? 1018
      : questionPageCount * 1018 + Math.max(0, questionPageCount - 1) * 24;

  const rollFilledCount = studentMeta.roll.filter((d) => d !== null).length;
  const regFilledCount = studentMeta.registration.filter((d) => d !== null).length;
  const subjFilledCount = studentMeta.subjectCode.filter((d) => d !== null).length;

  return (
    <div className="min-h-screen flex flex-col bg-[#e6e9ef] text-slate-900">
      {/* Slim Top Utility Bar (strict 3-zone contract, hidden when printing) */}
      <header className="bg-white border-b border-slate-200 no-print">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={handleSecretBrandTap}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 select-none text-left bg-transparent border-0 p-0 cursor-default"
          >
            SSC OMR Simulator
          </button>

          <div className="hidden md:flex items-center gap-3 text-xs text-slate-600 whitespace-nowrap">
            <span>
              {isAdminPortal
                ? 'Admin Portal · Manage Questions & Keys'
                : isLiveExam
                ? 'Locked Exam Environment'
                : mode === 'result'
                ? 'Evaluated Exam Result'
                : 'Board OMR & MCQ Exam Portal'}
            </span>
            {activeKeyCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">
                  {activeKeyCount} active question{activeKeyCount === 1 ? '' : 's'}
                </span>
              </>
            )}
            {(isAdminPortal || isLiveExam || mode === 'result') &&
              paperSetCode !== null &&
              !isPrepActive && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-bengali">Set {letters[paperSetCode]}</span>
                </>
              )}
            {isAdminPortal && hasQuestions && (
              <>
                <span aria-hidden="true">·</span>
                <span>4 Shuffled Sets Ready</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {isAdminPortal ? (
              <>
                <button
                  type="button"
                  onClick={
                    sheetView === 'question'
                      ? handleDownloadQuestionPaperPdf
                      : handleDownloadOmrPdf
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  style={{ backgroundColor: '#D11479' }}
                >
                  <Download className="w-3.5 h-3.5" />
                  {sheetView === 'question' ? 'Download Paper (PDF)' : 'Download OMR (PDF)'}
                </button>
                <button
                  type="button"
                  onClick={handleExitToHome}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Exit Admin
                </button>
              </>
            ) : isLiveExam ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                <Lock className="w-3.5 h-3.5 text-pink-700" />
                Exam Locked
              </span>
            ) : mode === 'result' ? (
              <button
                type="button"
                onClick={
                  sheetView === 'question'
                    ? handleDownloadQuestionPaperPdf
                    : handleDownloadOmrPdf
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                style={{ backgroundColor: '#D11479' }}
              >
                <Download className="w-3.5 h-3.5" />
                {sheetView === 'question' ? 'Download Paper (PDF)' : 'Download OMR (PDF)'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartPublicExam}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                style={{ backgroundColor: '#D11479' }}
              >
                <Play className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'পরীক্ষা দিন' : 'Start Test'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Workspace (Centered Full-Space Canvas, No Right Sidebar) */}
      <main
        className={`flex-1 w-full mx-auto px-3 sm:px-6 py-5 sm:py-6 flex flex-col items-center ${
          sheetView === 'split' ? 'max-w-[1480px]' : 'max-w-[920px]'
        }`}
      >
        <div
          className={`w-full flex flex-col items-center gap-3.5 ${
            sheetView === 'split' ? 'max-w-[1460px]' : 'max-w-[760px]'
          }`}
        >
          {/* Workspace Toolbar: Tabs + Admin/Export Controls + Language */}
          <div className="w-full flex flex-wrap items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-md px-3 py-2 no-print">
            {/* Sheet / Tab Segmented Control */}
            <div
              className="inline-flex items-center bg-slate-100 p-0.5 rounded-md border border-slate-200"
              role="group"
              aria-label="Select simulator view"
            >
              {!isAdminPortal && !isLiveExam && mode !== 'result' && (
                <button
                  type="button"
                  onClick={() => setSheetView('home')}
                  className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                    sheetView === 'home'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Home className="w-3.5 h-3.5" />
                  Home
                </button>
              )}

              <button
                type="button"
                onClick={() => setSheetView('omr')}
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                  sheetView === 'omr'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                OMR Sheet
              </button>

              {(isAdminPortal || isLiveExam || mode === 'result') && (
                <>
                  <button
                    type="button"
                    onClick={() => setSheetView('question')}
                    className={`px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                      sheetView === 'question'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Question Paper
                    {questionPaper.questions.length > 0
                      ? ` (${questionPaper.questions.length})`
                      : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetView('split')}
                    className={`px-3 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                      sheetView === 'split'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Split View
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isAdminPortal && mode === 'setter' && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      openQuestionEditor(
                        'edit',
                        questionPaper.questions[0]?.number ?? null
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded transition-colors whitespace-nowrap cursor-pointer"
                    style={{ backgroundColor: '#D11479' }}
                  >
                    {questionPaper.questions.length > 0 ? (
                      <Pencil className="w-3.5 h-3.5" />
                    ) : (
                      <FilePlus2 className="w-3.5 h-3.5" />
                    )}
                    Edit Questions
                  </button>

                  {activeKeyCount > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleLockAndStartStudent}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5 text-pink-700" />
                        Start Test
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyShareLink}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {copiedLink ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            Copied
                          </>
                        ) : (
                          <>
                            <ClipboardCopy className="w-3.5 h-3.5" />
                            Share Link
                          </>
                        )}
                      </button>
                    </>
                  )}
                </>
              )}

              {(isAdminPortal || mode === 'result') && sheetView !== 'home' && (
                <>
                  <button
                    type="button"
                    onClick={
                      sheetView === 'question'
                        ? handleDownloadQuestionPaper
                        : handleDownloadSheet
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {sheetView === 'question' ? 'Paper PNG' : 'OMR PNG'}
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print
                  </button>
                </>
              )}

              {/* Language Switcher */}
              <div
                className="inline-flex items-center bg-slate-100 p-0.5 rounded-md border border-slate-200"
                role="group"
                aria-label="Select OMR and Question Paper language"
              >
                <button
                  type="button"
                  onClick={() => handleChangeLang('bn')}
                  className={`px-2.5 py-1 text-xs font-bengali font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                    lang === 'bn'
                      ? 'bg-pink-700 text-white shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  বাংলা
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeLang('en')}
                  className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer ${
                    lang === 'en'
                      ? 'bg-pink-700 text-white shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  English
                </button>
              </div>
            </div>
          </div>

          {/* Slim Student Exam Bar (Only during active exam) */}
          {isLiveExam && (
            <div className="w-full bg-white border border-slate-200 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <Lock className="w-3.5 h-3.5 text-pink-700" />
                  <span>{keyConfig.examTitle || 'SSC / HSC OMR Test'}</span>
                </div>

                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold border ${
                    lockViolations > 0
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {lockViolations > 0 ? (
                    <ShieldAlert className="w-3.5 h-3.5" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  Exam Lock · {lockViolations}/2 Warnings
                </span>

                {isPrepActive ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-mono-tabular font-bold px-2.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300">
                      <Clock className="w-3.5 h-3.5 text-amber-700" />
                      {lang === 'bn' ? 'নিবন্ধন সময়:' : 'OMR Registration:'}{' '}
                      {formatClock(prepSecondsLeft ?? 0)}
                    </span>
                    <span className="font-mono-tabular text-slate-600">
                      Roll <strong className="text-slate-900">{rollFilledCount}/6</strong> · Reg{' '}
                      <strong className="text-slate-900">{regFilledCount}/10</strong> · Subj{' '}
                      <strong className="text-slate-900">{subjFilledCount}/3</strong>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-mono-tabular text-slate-600">
                      Locked: <strong className="text-slate-900">{studentAnsweredCount}/{activeKeyCount}</strong>
                    </span>
                    {secondsLeft !== null && (
                      <span
                        className={`inline-flex items-center gap-1 font-mono-tabular font-bold px-2 py-0.5 rounded ${
                          secondsLeft <= 60
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        {formatClock(secondsLeft)}
                      </span>
                    )}
                    {studentMeta.setCode === null && (
                      <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {lang === 'bn'
                          ? 'সেট কোড ভরাট না করলে পরীক্ষা বাতিল/বহিষ্কৃত হবে!'
                          : 'Fill Set Code or Exam Expelled!'}
                      </span>
                    )}
                  </>
                )}

                {penFillingType && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-neutral-900 text-white font-mono-tabular text-[11px]">
                    <span className="w-2 h-2 rounded-full bg-pink-400 animate-pulse" />
                    {penFillingType === 'big'
                      ? 'Filling big circle (1.395 s)...'
                      : 'Filling small circle (1.078 s)...'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isFullscreenActive && (
                  <button
                    type="button"
                    onClick={enterExamFullscreen}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5 text-pink-700" />
                    Lock Fullscreen
                  </button>
                )}
                {isPrepActive && (
                  <button
                    type="button"
                    onClick={handleClearStudentMetadata}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset IDs
                  </button>
                )}
                <button
                  type="button"
                  disabled={isPrepActive}
                  onClick={handleSubmitExam}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  style={{ backgroundColor: '#D11479' }}
                >
                  <Send className="w-3.5 h-3.5" />
                  Submit & Evaluate
                </button>
              </div>
            </div>
          )}

          {/* Evaluation Result Summary Card (Only in Result Mode) */}
          {mode === 'result' && evaluation && (
            <div
              className={`w-full bg-white rounded-md p-4 space-y-3 no-print border ${
                evaluation.isExpelled ? 'border-red-400 ring-1 ring-red-200' : 'border-slate-200'
              }`}
            >
              {evaluation.isExpelled && (
                <div className="flex items-center justify-between gap-3 bg-red-600 text-white rounded px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2 font-bold">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? 'পরীক্ষা বাতিল / বহিষ্কৃত (EXAM EXPELLED)'
                        : 'EXAM EXPELLED — RESULT CANCELLED'}
                    </span>
                  </div>
                  <span className="font-mono-tabular font-bold uppercase tracking-wider">
                    0 / {evaluation.totalActive}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <div>
                    <div className="text-xs text-slate-500">Obtained Score</div>
                    <div
                      className={`text-xl font-mono-tabular font-bold ${
                        evaluation.isExpelled ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {evaluation.netScore}{' '}
                      <span className="text-xs font-medium text-slate-500">
                        / {evaluation.totalActive} ({evaluation.percentage}%)
                      </span>
                    </div>
                  </div>
                  <div className="h-8 w-px bg-slate-200 hidden sm:block" />
                  <div className="flex items-center gap-3 text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {evaluation.correctCount} Right
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-red-700 bg-red-50 border border-red-200 px-2 py-1 rounded">
                      <XCircle className="w-3.5 h-3.5" />
                      {evaluation.wrongCount} Wrong
                    </span>
                    <span className="font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-1 rounded">
                      {evaluation.unansweredCount} Blank
                    </span>
                    <span
                      className={`font-mono-tabular font-bold ${
                        evaluation.isExpelled ? 'text-red-700' : 'text-slate-800'
                      }`}
                    >
                      {evaluation.isExpelled
                        ? 'Status: EXPELLED'
                        : `Grade ${evaluation.grade} · GPA ${evaluation.gpa}`}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {questionPaper.questions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowQuestionAnswerMarks((p) => !p)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {showQuestionAnswerMarks ? 'Hide Key Marks' : 'Mark Answers'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowResultDetails((p) => !p)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                  >
                    {showResultDetails ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={handleRetakeExam}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retake
                  </button>
                  {!isFromSharedLink && (
                    <button
                      type="button"
                      onClick={handleExitToHome}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded cursor-pointer"
                    >
                      <Home className="w-3.5 h-3.5" />
                      Back to Home
                    </button>
                  )}
                </div>
              </div>

              {evaluation.setCodeWarning && (
                <div
                  className={`flex items-center gap-2 rounded px-3 py-2 text-xs font-medium border ${
                    evaluation.isExpelled
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <AlertTriangle
                    className={`w-3.5 h-3.5 shrink-0 ${
                      evaluation.isExpelled ? 'text-red-700' : 'text-amber-700'
                    }`}
                  />
                  <span>{evaluation.setCodeWarning}</span>
                </div>
              )}

              {showResultDetails && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-2 border-t border-slate-100 max-h-48 overflow-y-auto text-xs">
                  {evaluation.details.map((item) => (
                    <div
                      key={item.questionNo}
                      className={`flex items-center justify-between px-2 py-1 rounded border ${
                        item.status === 'correct'
                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                          : item.status === 'wrong'
                          ? 'bg-red-50/70 border-red-200 text-red-900'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      <span className="font-mono-tabular font-bold">Q{item.questionNo}</span>
                      <span className="font-bengali">
                        {item.studentOption !== null ? letters[item.studentOption] : '—'}/
                        <strong>{letters[item.correctOption]}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Translation Feedback Banners (visible across all sheet views) */}
          {(isTranslatingPaper || translationError) && (
            <div className="w-full flex flex-col gap-2 no-print">
              {isTranslatingPaper && (
                <div className="w-full flex items-center gap-2 bg-pink-50 border border-pink-200 text-pink-900 rounded-md px-3 py-2 text-xs font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-pink-700" />
                  <span>
                    {lang === 'bn'
                      ? 'প্রশ্নপত্র স্বয়ংক্রিয়ভাবে বাংলায় অনুবাদ করা হচ্ছে...'
                      : 'Translating question paper to English automatically...'}
                  </span>
                </div>
              )}

              {translationError && (
                <div className="w-full flex items-center justify-between gap-2 bg-red-50 border border-red-200 text-red-800 rounded-md px-3 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{translationError}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void runPaperTranslation(lang, questionPaper)}
                      className="font-semibold underline cursor-pointer"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => setTranslationError(null)}
                      className="underline cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Question-Only SSC Subject Selector & Automated Translator Bar (Admin Portal Only) */}
          {isAdminPortal && mode === 'setter' && (sheetView === 'question' || sheetView === 'split') && (
            <div className="w-full flex flex-col gap-2 no-print">
              <div className="w-full flex flex-wrap items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-md px-3 py-2">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                  <label
                    htmlFor="ssc-question-subject-select"
                    className="text-xs font-semibold text-slate-700 whitespace-nowrap"
                  >
                    {lang === 'bn'
                      ? 'প্রশ্নপত্রের বিষয় ও কোড (SSC):'
                      : 'SSC Subject:'}
                  </label>
                  <select
                    id="ssc-question-subject-select"
                    value={questionPaper.meta.sscSubjectCode || ''}
                    onChange={(e) => handleSelectQuestionSubject(e.target.value)}
                    className="flex-1 min-w-[190px] max-w-full sm:max-w-[300px] px-2.5 py-1.5 text-xs font-bengali bg-slate-50 border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-600 cursor-pointer"
                  >
                    <option value="">
                      {lang === 'bn'
                        ? '— কাস্টম / তালিকা থেকে বিষয় —'
                        : '— Custom / Choose SSC Subject —'}
                    </option>
                    {SSC_GROUP_ORDER.map((group) => (
                      <optgroup key={group} label={SSC_GROUP_LABELS[group][lang]}>
                        {SSC_SUBJECTS.filter((s) => s.group === group).map((sub) => (
                          <option key={sub.code} value={sub.code}>
                            {formatSscSubjectOptionLabel(sub, lang)}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                {/* 4 Shuffled Sets + Automated Translator Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  {hasQuestions && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div
                        className="inline-flex items-center bg-slate-100 p-0.5 rounded-md border border-slate-200"
                        role="group"
                        aria-label="Preview 4 shuffled question sets"
                      >
                        {([0, 1, 2, 3] as OptionIndex[]).map((setIdx) => (
                          <button
                            key={setIdx}
                            type="button"
                            onClick={() => {
                              setPreviewSetCode(setIdx);
                              setKeyConfig((prev) => ({
                                ...prev,
                                expectedSetCode: setIdx,
                              }));
                            }}
                            className={`px-2 py-1 text-xs font-bengali font-semibold rounded transition-colors cursor-pointer ${
                              previewSetCode === setIdx
                                ? 'bg-white text-pink-700 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                            title={
                              setIdx === 0
                                ? 'Base Set'
                                : `Shuffled Set ${letters[setIdx]}`
                            }
                          >
                            {lang === 'bn' ? `সেট ${letters[setIdx]}` : `Set ${letters[setIdx]}`}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={handleReshuffleSets}
                        title="Re-shuffle the 3 additional sets"
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded transition-colors cursor-pointer"
                      >
                        <Shuffle className="w-3.5 h-3.5" />
                        Reshuffle
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadAllFourSetsPdf}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white rounded transition-colors cursor-pointer"
                        style={{ backgroundColor: '#D11479' }}
                      >
                        <Download className="w-3.5 h-3.5" />
                        All 4 Sets PDF
                      </button>
                    </div>
                  )}

                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoTranslateEnabled}
                      onChange={(e) => setAutoTranslateEnabled(e.target.checked)}
                      className="rounded border-slate-300 text-pink-700 focus:ring-pink-600"
                    />
                    <span>Auto-Translate</span>
                  </label>

                  {questionPaper.questions.length > 0 && (
                    <button
                      type="button"
                      disabled={isTranslatingPaper}
                      onClick={() => void runPaperTranslation(lang, questionPaper)}
                      title={`Translate all questions into ${lang === 'bn' ? 'Bangla' : 'English'}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-pink-800 bg-pink-50 hover:bg-pink-100 border border-pink-200 rounded transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {isTranslatingPaper ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Languages className="w-3.5 h-3.5" />
                      )}
                      {lang === 'bn' ? 'Translate → বাংলা' : 'Translate → English'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Public Home Tab Landing (Test-Takers View) */}
          {sheetView === 'home' && !isAdminPortal && !isLiveExam && mode !== 'result' ? (
            <div className="w-full bg-white border border-slate-200 rounded-md shadow-xs p-6 sm:p-8 space-y-6">
              <div className="border-b border-slate-200 pb-5 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-pink-700">
                  {lang === 'bn'
                    ? 'অনলাইন ওএমআর ও বহুনির্বাচনি পরীক্ষা কেন্দ্র'
                    : 'Online Board-Standard OMR & MCQ Examination'}
                </div>
                <h1
                  onClick={handleSecretBrandTap}
                  className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 select-none cursor-default inline-block"
                >
                  SSC OMR Simulator
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-2xl">
                  {lang === 'bn'
                    ? 'প্রকৃত এস.এস.সি বোর্ড ওএমআর শীট এবং প্রশ্নপত্রের সাথে সময়সীমা ও পরীক্ষার নিয়মাবলি মেনে সরাসরি মূল্যায়ন পরীক্ষায় অংশগ্রহণ করুন।'
                    : 'Take a timed, board-standard SSC / HSC MCQ examination with authentic OMR bubbling, 4 shuffled question sets, and instant automated evaluation.'}
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-md p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {activeKeyCount > 0
                        ? lang === 'bn'
                          ? 'সক্রিয় পরীক্ষা'
                          : 'Active Exam Ready'
                        : lang === 'bn'
                        ? 'বোর্ড নমুনা অনুশীলন পরীক্ষা'
                        : 'Built-in Board Practice Exam'}
                    </div>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 font-bengali mt-0.5">
                      {activeKeyCount > 0
                        ? keyConfig.examTitle ||
                          questionPaper.meta.subjectName ||
                          (lang === 'bn' ? 'এস.এস.সি বহুনির্বাচনি পরীক্ষা' : 'SSC MCQ Test')
                        : lang === 'bn'
                        ? 'এস.এস.সি বোর্ড নমুনা বহুনির্বাচনি পরীক্ষা'
                        : 'SSC Board Sample MCQ Test'}
                    </h2>
                  </div>
                  <span className="px-2.5 py-1 text-xs font-mono-tabular font-semibold bg-white border border-slate-200 rounded text-slate-800">
                    {activeKeyCount > 0
                      ? `${activeKeyCount} MCQ`
                      : '15 MCQ'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="bg-white border border-slate-200 rounded px-3.5 py-2.5">
                    <div className="text-slate-500">
                      {lang === 'bn' ? 'প্রশ্নপত্র ও সেট' : 'Questions & Sets'}
                    </div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {activeKeyCount > 0
                        ? `${activeKeyCount} Qs · 4 Shuffled Sets`
                        : '15 Qs · 4 Shuffled Sets'}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded px-3.5 py-2.5">
                    <div className="text-slate-500">
                      {lang === 'bn' ? 'নির্ধারিত সময়' : 'Time Allowance'}
                    </div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {activeKeyCount > 0
                        ? keyConfig.durationMinutes > 0
                          ? `2m OMR + ${keyConfig.durationMinutes} min`
                          : '2m OMR + Untimed'
                        : '2m OMR + 15 min'}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded px-3.5 py-2.5">
                    <div className="text-slate-500">
                      {lang === 'bn' ? 'নেগেটিভ মার্কিং' : 'Negative Marking'}
                    </div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {activeKeyCount > 0 && keyConfig.negativeMark > 0
                        ? `-${keyConfig.negativeMark} per wrong`
                        : lang === 'bn'
                        ? 'নেই (0)'
                        : 'None (0)'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs text-slate-700">
                <div className="font-bold text-slate-900">
                  {lang === 'bn' ? 'পরীক্ষার গুরুত্বপূর্ণ নিয়মাবলি:' : 'Important Exam Rules:'}
                </div>
                <ul className="list-disc pl-5 space-y-1.5 leading-relaxed">
                  <li>
                    {lang === 'bn'
                      ? 'প্রথমে ২ মিনিট সময় পাবেন ওএমআর শীটে রোল নম্বর, রেজিস্ট্রেশন নম্বর ও বিষয় কোড পূরণের জন্য; এরপর প্রশ্নপত্র ও নির্ধারিত সেট কোড প্রকাশিত হবে।'
                      : 'You will receive a 2-minute window to fill your Roll, Registration, and Subject Code on the OMR before your random shuffled Question Set reveals.'}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? 'প্রশ্নের সাথে মিল রেখে অবশ্যই সেট কোড বৃত্ত ভরাট করতে হবে, নতুবা উত্তরপত্র বাতিল/বহিষ্কৃত হবে।'
                      : 'You must fill in the matching Set Code bubble on the OMR sheet or your exam will be marked expelled.'}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? 'কালো কালির বল-পয়েন্ট নিয়মে একবার উত্তর বৃত্ত ভরাট করলে তা আর পরিবর্তন করা যাবে না। পরীক্ষা চলাকালীন অন্য ট্যাবে গেলে পরীক্ষা বাতিল হতে পারে।'
                      : 'Once an MCQ option is bubbled it locks permanently. Switching tabs or leaving the exam window triggers the exam lock.'}
                  </li>
                </ul>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleStartPublicExam}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white rounded-md transition-colors cursor-pointer"
                  style={{ backgroundColor: '#D11479' }}
                >
                  <Play className="w-4 h-4" />
                  {lang === 'bn' ? 'পরীক্ষা শুরু করুন' : 'Start Exam'}
                </button>
                <button
                  type="button"
                  onClick={() => setSheetView('omr')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'খালি ওএমআর শীট দেখুন' : 'Preview Blank OMR Sheet'}
                </button>
              </div>
            </div>
          ) : (
            /* Sheet Render Stage */
            <div
              ref={sheetViewportRef}
              className={`w-full flex ${
                sheetView === 'split'
                  ? 'flex-col xl:flex-row items-center xl:items-start justify-center gap-4'
                  : 'justify-center'
              }`}
            >
              {(sheetView === 'question' || sheetView === 'split') && (
                <div className="flex flex-col items-center gap-2 shrink-0">
                  {sheetView === 'split' && hasQuestions && !isPrepActive && (
                    <div
                      className="no-print flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-md px-2.5 py-1.5 shadow-2xs"
                      style={{ width: `${720 * currentScale}px` }}
                    >
                      <div className="inline-flex items-center bg-slate-100 p-0.5 rounded border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setSplitPaperMode('slide')}
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                            splitPaperMode === 'slide'
                              ? 'bg-white text-pink-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Slide Pages
                        </button>
                        <button
                          type="button"
                          onClick={() => setSplitPaperMode('scroll')}
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                            splitPaperMode === 'scroll'
                              ? 'bg-white text-pink-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Scroll Pages
                        </button>
                      </div>

                      {splitPaperMode === 'slide' ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={clampedPageIndex <= 0}
                            onClick={() => setQuestionPageIndex((p) => Math.max(0, p - 1))}
                            className="p-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            aria-label="Previous question page"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <div className="flex items-center gap-1">
                            {Array.from({ length: questionPageCount }, (_, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setQuestionPageIndex(idx)}
                                className={`px-2 py-0.5 text-[11px] font-mono-tabular font-bold rounded transition-colors cursor-pointer ${
                                  clampedPageIndex === idx
                                    ? 'text-white'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                                style={
                                  clampedPageIndex === idx
                                    ? { backgroundColor: '#D11479' }
                                    : undefined
                                }
                              >
                                {idx + 1}
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            disabled={clampedPageIndex >= questionPageCount - 1}
                            onClick={() =>
                              setQuestionPageIndex((p) =>
                                Math.min(questionPageCount - 1, p + 1)
                              )
                            }
                            className="p-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                            aria-label="Next question page"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-500">
                          Scroll inside paper ({questionPageCount}{' '}
                          {questionPageCount === 1 ? 'page' : 'pages'})
                        </span>
                      )}
                    </div>
                  )}

                  <div
                    className="omr-print-wrapper shrink-0"
                    style={{
                      width: `${720 * currentScale}px`,
                      height: `${questionTotalHeight * currentScale}px`,
                    }}
                  >
                    <div
                      className="omr-print-scale"
                      style={{
                        width: '720px',
                        transform: `scale(${currentScale})`,
                        transformOrigin: 'top left',
                      }}
                    >
                      {isPrepActive ? (
                        <div
                          className={`bg-white border border-neutral-300 shadow-[0_6px_32px_rgba(15,23,42,0.14)] flex flex-col items-center justify-center text-center px-12 py-12 ${
                            lang === 'bn' ? 'font-question-bn' : 'font-question-en'
                          }`}
                          style={{ width: '720px', height: '1018px' }}
                        >
                          <div className="max-w-md space-y-5">
                            <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-pink-50 border border-pink-200 text-pink-700 mx-auto">
                              <Lock className="w-6 h-6" />
                            </div>

                            <div className="space-y-1.5">
                              <div className="text-xs font-bold uppercase tracking-wider text-pink-700">
                                {lang === 'bn'
                                  ? 'পরীক্ষা শুরুর পূর্বপ্রস্তুতি (২ মিনিট)'
                                  : 'Pre-Exam OMR Registration Window (2 Minutes)'}
                              </div>
                              <h2 className="text-xl font-bold text-neutral-900">
                                {lang === 'bn'
                                  ? 'প্রথমে আপনার ওএমআর শীট পূরণ করুন'
                                  : 'Fill In Your OMR Details First'}
                              </h2>
                              <p className="text-sm text-neutral-600 leading-relaxed">
                                {lang === 'bn'
                                  ? 'রোল নম্বর, রেজিস্ট্রেশন নম্বর, বিষয় কোড ও পরীক্ষার সাল পূরণ করুন। ২ মিনিট সময় শেষ হলে আপনার প্রশ্নপত্র ও সেট কোড স্বয়ংক্রিয়ভাবে প্রকাশিত হবে।'
                                  : 'Complete your Roll Number, Registration Number, Subject Code, and Year on the OMR sheet. Your random shuffled Question Paper & Set Code will unlock automatically when the 2-minute window ends.'}
                              </p>
                            </div>

                            <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-neutral-900 text-white font-mono-tabular text-2xl font-bold tracking-wider">
                              <Clock className="w-5 h-5 text-pink-400" />
                              <span>{formatClock(prepSecondsLeft ?? 0)}</span>
                            </div>

                            <div className="grid grid-cols-3 gap-2.5 text-xs pt-2">
                              <div className="border border-neutral-200 rounded px-3 py-2 bg-neutral-50">
                                <div className="text-neutral-500">
                                  {lang === 'bn' ? 'রোল নম্বর' : 'Roll No.'}
                                </div>
                                <div className="font-mono-tabular font-bold text-neutral-900 mt-0.5">
                                  {toLocalizedNumber(rollFilledCount, lang)} / {toLocalizedNumber(6, lang)}
                                </div>
                              </div>
                              <div className="border border-neutral-200 rounded px-3 py-2 bg-neutral-50">
                                <div className="text-neutral-500">
                                  {lang === 'bn' ? 'রেজিস্ট্রেশন' : 'Registration'}
                                </div>
                                <div className="font-mono-tabular font-bold text-neutral-900 mt-0.5">
                                  {toLocalizedNumber(regFilledCount, lang)} / {toLocalizedNumber(10, lang)}
                                </div>
                              </div>
                              <div className="border border-neutral-200 rounded px-3 py-2 bg-neutral-50">
                                <div className="text-neutral-500">
                                  {lang === 'bn' ? 'বিষয় কোড' : 'Subject Code'}
                                </div>
                                <div className="font-mono-tabular font-bold text-neutral-900 mt-0.5">
                                  {toLocalizedNumber(subjFilledCount, lang)} / {toLocalizedNumber(3, lang)}
                                </div>
                              </div>
                            </div>

                            {sheetView === 'question' && (
                              <button
                                type="button"
                                onClick={() => setSheetView('split')}
                                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded cursor-pointer"
                                style={{ backgroundColor: '#D11479' }}
                              >
                                {lang === 'bn'
                                  ? 'ওএমআর শীট ও প্রশ্ন পাশাপাশি দেখুন'
                                  : 'Open Split View to Fill OMR'}
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <QuestionPaperSheet
                          lang={lang}
                          meta={questionPaper.meta}
                          questions={displayedQuestions}
                          subjectCode={paperSubjectCode}
                          setCode={paperSetCode}
                          correctAnswers={displayedKeyAnswers}
                          showAnswerMarks={isAdminPortal && mode === 'setter' ? showQuestionAnswerMarks : mode === 'result' && showQuestionAnswerMarks}
                          canEdit={isAdminPortal && mode === 'setter'}
                          layoutMode={activePaperLayoutMode}
                          activePageIndex={clampedPageIndex}
                          onEditQuestion={(qNo) => {
                            const baseQNo = hasQuestions
                              ? activeDisplaySet.originMap[qNo] ?? qNo
                              : qNo;
                            openQuestionEditor('edit', baseQNo);
                          }}
                          onEditHeader={() => openQuestionEditor('header', null)}
                          onOpenBulkImport={() =>
                            openQuestionEditor(
                              'edit',
                              questionPaper.questions[0]?.number ?? null
                            )
                          }
                          onLoadSamplePaper={handleLoadSamplePaper}
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}

              {(sheetView === 'omr' || sheetView === 'split') && (
                <div
                  className="omr-print-wrapper shrink-0"
                  style={{
                    width: `${720 * currentScale}px`,
                    height: `${1018 * currentScale}px`,
                  }}
                >
                  <div
                    className="omr-print-scale"
                    style={{
                      width: '720px',
                      transform: `scale(${currentScale})`,
                      transformOrigin: 'top left',
                    }}
                  >
                    <OmrSheet
                      lang={lang}
                      mode={mode}
                      answers={sheetAnswersToRender}
                      correctAnswers={sheetCorrectToRender}
                      metadata={activeMeta}
                      evaluation={evaluation}
                      prepLocked={isPrepActive}
                      onToggleQuestionBubble={handleToggleQuestionBubble}
                      onUpdateRollDigit={handleUpdateRollDigit}
                      onUpdateRegDigit={handleUpdateRegDigit}
                      onUpdateSubjectDigit={handleUpdateSubjectDigit}
                      onUpdateSetCode={handleUpdateSetCode}
                      onUpdateYearTail={handleUpdateYearTail}
                      onUpdateInvigilatorSign={handleUpdateInvigilatorSign}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Unified Question Paper & OMR Settings Pop-Up Modal (Admin Portal Only) */}
      {isAdminPortal && mode === 'setter' && editorModalOpen && (
        <QuestionEditorModal
          open={editorModalOpen}
          lang={lang}
          initialTab={editorInitialTab}
          initialQuestionNumber={editorQuestionNo}
          currentMeta={questionPaper.meta}
          currentQuestions={questionPaper.questions}
          currentKeyAnswers={keyConfig.answers}
          currentSetCode={paperSetCode}
          currentKeyConfig={keyConfig}
          showQuestionAnswerMarks={showQuestionAnswerMarks}
          onClose={() => setEditorModalOpen(false)}
          onApplyQuestions={handleApplyBulkQuestions}
          onClearQuestions={handleClearQuestions}
        />
      )}

      {/* Secret Code Modal for Hidden 5-Tap Admin Portal Access */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center gap-2 text-slate-900">
              <Lock className="w-4 h-4 text-pink-700" />
              <h3 className="text-sm font-bold">Admin Portal Access</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Enter the secret code to open the Admin Portal and manage, edit, or delete exam questions.
            </p>
            <form onSubmit={handleVerifyPin} className="space-y-3">
              <input
                type="password"
                autoFocus
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  if (pinError) setPinError(null);
                }}
                placeholder="Enter Secret Code"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
              />
              {pinError && <p className="text-xs text-red-600 font-medium">{pinError}</p>}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPinModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-md cursor-pointer"
                  style={{ backgroundColor: '#D11479' }}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Open Admin Portal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Exam Lock Violation Warning Overlay (Anti-Google / Anti-Tab-Switch Lock) */}
      {isLiveExam && lockWarningOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 no-print">
          <div className="bg-white border-2 border-red-600 rounded-lg max-w-md w-full p-6 shadow-2xl space-y-4 text-center">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-red-50 border border-red-200 text-red-700 mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <div className="text-xs font-bold uppercase tracking-wider text-red-700">
                Exam Lock Violation ({lockViolations}/2)
              </div>
              <h3 className="text-base font-bold text-slate-900">
                {lang === 'bn'
                  ? 'পরীক্ষা চলাকালীন ট্যাব বা উইন্ডো ত্যাগ করা নিষিদ্ধ!'
                  : 'Leaving This Exam Tab Is Strictly Prohibited!'}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {lang === 'bn'
                  ? 'সতর্কবার্তা: গুগল বা অন্য কোনো ট্যাব ব্যবহার করার চেষ্টা শনাক্ত হয়েছে। দ্বিতীয়বার এই ট্যাব ছেড়ে গেলে আপনার পরীক্ষা সাথে সাথে বহিষ্কৃত (Expelled) হবে।'
                  : 'Warning: Switching tabs or leaving the exam window was detected. Leaving this tab one more time before submitting or time expiring will immediately expel your exam.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                enterExamFullscreen();
                setLockWarningOpen(false);
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white rounded-md cursor-pointer"
              style={{ backgroundColor: '#D11479' }}
            >
              <Maximize2 className="w-4 h-4" />
              {lang === 'bn'
                ? 'লক করা পরীক্ষায় ফিরে যান'
                : 'Return to Locked Exam (Fullscreen)'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
