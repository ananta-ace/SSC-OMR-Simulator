import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCopy,
  Clock,
  Cloud,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  FolderOpen,
  Globe,
  Home,
  KeyRound,
  Languages,
  Loader2,
  Lock,
  LogOut,
  Maximize2,
  Pencil,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { ADMIN_EMAIL, auth, googleProvider } from './firebase';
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
import {
  AdminPasswordRecord,
  DEFAULT_ADMIN_PASSWORD,
  ExamFileSummary,
  createNewExamFileId,
  deleteExamFileFromFirestore,
  fetchAllAdminExamFiles,
  fetchCloudAdminPasswordRecord,
  fetchPublishedExamFiles,
  loadExamFileWithQuestions,
  loadLocalAdminPasswordRecord,
  resetAdminPasswordToDefault,
  saveCustomAdminPassword,
  saveExamFileToFirestore,
  syncPendingLocalAdminPasswordToCloud,
  toggleExamPublishInFirestore,
  verifyAdminPortalPassword,
} from './utils/examRepository';

const SSC_GROUP_ORDER: SscGroup[] = [
  'compulsory',
  'science',
  'business',
  'humanities',
  'elective',
];

type SheetView = 'home' | 'admin_home' | 'omr' | 'question' | 'split';

const PREP_DURATION_SECONDS = 120; // 2-minute OMR registration window before questions reveal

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
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinShowPassword, setPinShowPassword] = useState(false);
  const [isVerifyingPin, setIsVerifyingPin] = useState(false);
  const [isUnlockingWithGoogle, setIsUnlockingWithGoogle] = useState(false);

  // Global Admin Portal Password State (salted SHA-256 hash in Firestore + localStorage)
  const [adminPasswordRecord, setAdminPasswordRecord] = useState<AdminPasswordRecord | null>(
    () => loadLocalAdminPasswordRecord()
  );
  const hasUnsyncedLocalPasswordRef = useRef(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');
  const [showNewAdminPassword, setShowNewAdminPassword] = useState(false);
  const [isSavingAdminPassword, setIsSavingAdminPassword] = useState(false);
  const [passwordModalMessage, setPasswordModalMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Firebase Auth & Shared Exam File Library
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [publishedExams, setPublishedExams] = useState<ExamFileSummary[]>([]);
  const [isLoadingPublicExams, setIsLoadingPublicExams] = useState(true);
  const [publicExamsError, setPublicExamsError] = useState<string | null>(null);
  const [loadingExamId, setLoadingExamId] = useState<string | null>(null);
  const [examSearchQuery, setExamSearchQuery] = useState('');

  const [adminExams, setAdminExams] = useState<ExamFileSummary[]>([]);
  const [isLoadingAdminExams, setIsLoadingAdminExams] = useState(false);
  const [adminExamsError, setAdminExamsError] = useState<string | null>(null);

  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [activeExamFileName, setActiveExamFileName] = useState<string>('');
  const [activeExamIsExisting, setActiveExamIsExisting] = useState(false);
  const [activeExamIsPublished, setActiveExamIsPublished] = useState(true);
  const [isSavingExam, setIsSavingExam] = useState(false);
  const [examSaveMessage, setExamSaveMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [confirmDeleteExamId, setConfirmDeleteExamId] = useState<string | null>(null);
  const [busyExamActionId, setBusyExamActionId] = useState<string | null>(null);

  // Admin Home "Create New Exam File" Form State
  const [newExamFileName, setNewExamFileName] = useState('');
  const [newExamSubjectCode, setNewExamSubjectCode] = useState('');
  const [newExamLang, setNewExamLang] = useState<OmrLanguage>(initial.lang);
  const [newExamDuration, setNewExamDuration] = useState(25);
  const [newExamNegativeMark, setNewExamNegativeMark] = useState(0);
  const [newExamPublishImmediately, setNewExamPublishImmediately] = useState(true);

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
    if (isAdminPortal || examActive || mode === 'result') {
      brandTapTimesRef.current = [];
      return;
    }
    const now = Date.now();
    const recent = brandTapTimesRef.current.filter((t) => now - t <= 5000);
    recent.push(now);
    if (recent.length >= 5) {
      brandTapTimesRef.current = [];
      setPinInput('');
      setPinError(null);
      setPinShowPassword(false);
      setPinModalOpen(true);
    } else {
      brandTapTimesRef.current = recent;
    }
  }, [isAdminPortal, examActive, mode]);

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
  }, [sheetView, isAdminPortal]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [exportMenuOpen]);

  const singleSheetScale = viewportWidth < 720 ? viewportWidth / 720 : 1;
  const splitColWidth = viewportWidth >= 980 ? Math.floor((viewportWidth - 16) / 2) : viewportWidth;
  const splitSheetScale = splitColWidth < 720 ? splitColWidth / 720 : 1;

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const refreshPublicExams = useCallback(async () => {
    setIsLoadingPublicExams(true);
    setPublicExamsError(null);
    try {
      const list = await fetchPublishedExamFiles();
      setPublishedExams(list);
    } catch (err) {
      setPublicExamsError(
        err instanceof Error ? err.message : 'Unable to load exams.'
      );
    } finally {
      setIsLoadingPublicExams(false);
    }
  }, []);

  const refreshAdminExams = useCallback(async () => {
    if (!auth.currentUser) return;
    setIsLoadingAdminExams(true);
    setAdminExamsError(null);
    try {
      const list = await fetchAllAdminExamFiles();
      setAdminExams(list);
    } catch (err) {
      setAdminExamsError(
        err instanceof Error ? err.message : 'Unable to load admin exam files.'
      );
    } finally {
      setIsLoadingAdminExams(false);
    }
  }, []);

  useEffect(() => {
    void refreshPublicExams();
    void fetchCloudAdminPasswordRecord()
      .then((cloudRec) => {
        if (cloudRec && !hasUnsyncedLocalPasswordRef.current) {
          setAdminPasswordRecord(cloudRec);
        }
      })
      .catch(() => {
        // Fallback to localStorage / default if cloud config is unreachable
      });
  }, [refreshPublicExams]);

  useEffect(() => {
    if (isAdminPortal && authReady && authUser && authUser.email === ADMIN_EMAIL) {
      void refreshAdminExams();
      if (adminPasswordRecord?.source === 'local') {
        void syncPendingLocalAdminPasswordToCloud(adminPasswordRecord)
          .then((synced) => {
            if (synced) {
              hasUnsyncedLocalPasswordRef.current = false;
              setAdminPasswordRecord(synced);
            }
          })
          .catch(() => {
            // Keep local hash if sync fails temporarily
          });
      }
    }
  }, [isAdminPortal, authReady, authUser, adminPasswordRecord, refreshAdminExams]);

  // Persist language always; persist Admin's working draft locally only inside Admin Portal
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SAVED_LANG, lang);
      if (isAdminPortal && !isFromSharedLink) {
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
  }, [isAdminPortal, isFromSharedLink, keyConfig, lang, questionPaper]);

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

  const handleStartCloudExam = async (summary: ExamFileSummary) => {
    if (loadingExamId) return;
    setLoadingExamId(summary.id);
    setPublicExamsError(null);
    try {
      const loaded = await loadExamFileWithQuestions(summary);
      resetPenFillLock();
      brandTapTimesRef.current = [];
      paperCacheRef.current = { [loaded.summary.lang]: loaded.questionPaper };
      setEditorModalOpen(false);
      setPinModalOpen(false);
      setIsAdminPortal(false);
      setActiveExamId(loaded.summary.id);
      setActiveExamFileName(loaded.summary.fileName);
      setActiveExamIsExisting(true);
      setActiveExamIsPublished(loaded.summary.isPublished);
      setLang(loaded.summary.lang);
      setKeyConfig(loaded.keyConfig);
      setQuestionPaper(loaded.questionPaper);
      setLockViolations(0);
      setLockWarningOpen(false);
      setQuestionPageIndex(0);
      setStudentAnswers({});
      setStudentMeta(createEmptyMetadata());
      setEvaluation(null);
      setShowQuestionAnswerMarks(false);
      const qCount = loaded.questionPaper.questions.length;
      setAssignedStudentSet(
        qCount > 0 ? pickRandomSetCode() : loaded.keyConfig.expectedSetCode ?? 0
      );
      setPrepSecondsLeft(PREP_DURATION_SECONDS);
      setSecondsLeft(
        loaded.keyConfig.durationMinutes > 0
          ? loaded.keyConfig.durationMinutes * 60
          : null
      );
      setExamActive(true);
      setMode('student');
      enterExamFullscreen();
      setSheetView(qCount > 0 ? 'split' : 'omr');
    } catch (err) {
      setPublicExamsError(
        err instanceof Error ? err.message : 'Failed to open exam file.'
      );
    } finally {
      setLoadingExamId(null);
    }
  };

  const handleStartTopBarExam = () => {
    if (publishedExams.length > 0) {
      void handleStartCloudExam(publishedExams[0]);
      return;
    }
    setSheetView('omr');
  };

  const handleSignInAdmin = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.';
      if (msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Add "${host}" to Firebase Console > Authentication > Settings > Authorized domains to enable Google sign-in on this web address.`
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOutAdmin = async () => {
    setAuthError(null);
    try {
      await signOut(auth);
      setAdminExams([]);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign out failed.');
    }
  };

  const handleCreateNewExamFile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newExamFileName.trim();
    if (!trimmedName) return;

    const newId = createNewExamFileId();
    const baseMeta = createDefaultQuestionPaperMeta(newExamLang);
    const nextMeta = newExamSubjectCode
      ? applySscSubjectToMeta(baseMeta, newExamSubjectCode, newExamLang)
      : { ...baseMeta, subjectName: trimmedName };

    const nextKey: ExamKeyConfig = {
      ...createEmptyKeyConfig(),
      id: newId,
      lang: newExamLang,
      examTitle: trimmedName,
      setterName: keyConfig.setterName,
      lockPin: keyConfig.lockPin,
      durationMinutes: Math.max(0, Math.min(300, newExamDuration)),
      negativeMark: Math.max(0, Math.min(5, newExamNegativeMark)),
      expectedSubjectCode: nextMeta.subjectCodeDigits
        ? [...nextMeta.subjectCodeDigits]
        : [null, null, null],
      expectedSetCode: 0,
      answers: {},
    };
    const nextPaper: QuestionPaperState = {
      meta: nextMeta,
      questions: [],
      shuffleSeed: createFreshShuffleSeed(),
    };

    paperCacheRef.current = { [newExamLang]: nextPaper };
    setLang(newExamLang);
    setKeyConfig(nextKey);
    setQuestionPaper(nextPaper);
    setSetterMeta(() => {
      const m = createEmptyMetadata();
      m.subjectCode = [...nextKey.expectedSubjectCode];
      m.setCode = 0;
      return m;
    });
    setPreviewSetCode(0);
    setActiveExamId(newId);
    setActiveExamFileName(trimmedName);
    setActiveExamIsExisting(false);
    setActiveExamIsPublished(newExamPublishImmediately);
    setExamSaveMessage(null);
    setNewExamFileName('');
    setSheetView('question');
    setEditorInitialTab('edit');
    setEditorQuestionNo(null);
    setEditorModalOpen(true);
  };

  const handleEditCloudExam = async (summary: ExamFileSummary) => {
    if (busyExamActionId) return;
    setBusyExamActionId(summary.id);
    setAdminExamsError(null);
    setExamSaveMessage(null);
    try {
      const loaded = await loadExamFileWithQuestions(summary);
      paperCacheRef.current = { [loaded.summary.lang]: loaded.questionPaper };
      setLang(loaded.summary.lang);
      setKeyConfig((prev) => ({
        ...loaded.keyConfig,
        lockPin: prev.lockPin,
      }));
      setQuestionPaper(loaded.questionPaper);
      setSetterMeta((prev) => ({
        ...prev,
        subjectCode: [...loaded.keyConfig.expectedSubjectCode],
        setCode: loaded.keyConfig.expectedSetCode ?? 0,
      }));
      setPreviewSetCode(loaded.keyConfig.expectedSetCode ?? 0);
      setActiveExamId(loaded.summary.id);
      setActiveExamFileName(loaded.summary.fileName);
      setActiveExamIsExisting(true);
      setActiveExamIsPublished(loaded.summary.isPublished);
      setSheetView(
        loaded.questionPaper.questions.length > 0 ? 'question' : 'omr'
      );
    } catch (err) {
      setAdminExamsError(
        err instanceof Error ? err.message : 'Failed to open exam file.'
      );
    } finally {
      setBusyExamActionId(null);
    }
  };

  const handleTogglePublishCloudExam = async (summary: ExamFileSummary) => {
    if (busyExamActionId) return;
    setBusyExamActionId(summary.id);
    setAdminExamsError(null);
    try {
      const nextState = await toggleExamPublishInFirestore(summary);
      if (activeExamId === summary.id) {
        setActiveExamIsPublished(nextState);
      }
      await Promise.all([refreshAdminExams(), refreshPublicExams()]);
    } catch (err) {
      setAdminExamsError(
        err instanceof Error ? err.message : 'Failed to update publish status.'
      );
    } finally {
      setBusyExamActionId(null);
    }
  };

  const handleDeleteCloudExam = async (examId: string) => {
    if (busyExamActionId) return;
    setBusyExamActionId(examId);
    setAdminExamsError(null);
    try {
      await deleteExamFileFromFirestore(examId);
      setConfirmDeleteExamId(null);
      if (activeExamId === examId) {
        setActiveExamId(null);
        setActiveExamFileName('');
        setActiveExamIsExisting(false);
      }
      await Promise.all([refreshAdminExams(), refreshPublicExams()]);
    } catch (err) {
      setAdminExamsError(
        err instanceof Error ? err.message : 'Failed to delete exam file.'
      );
    } finally {
      setBusyExamActionId(null);
    }
  };

  const handleSaveActiveExam = async () => {
    if (isSavingExam) return;
    if (!authUser || authUser.email !== ADMIN_EMAIL) {
      setExamSaveMessage({
        type: 'error',
        text: `Please sign in with Google (${ADMIN_EMAIL}) to save exam files.`,
      });
      return;
    }

    const targetId = activeExamId || createNewExamFileId();
    const resolvedName =
      activeExamFileName.trim() ||
      keyConfig.examTitle.trim() ||
      questionPaper.meta.subjectName.trim() ||
      'Untitled Exam';

    setIsSavingExam(true);
    setExamSaveMessage(null);
    try {
      const saved = await saveExamFileToFirestore({
        examId: targetId,
        fileName: resolvedName,
        isExistingExam: Boolean(activeExamId && activeExamIsExisting),
        isPublished: activeExamIsPublished,
        lang,
        keyConfig: { ...keyConfig, id: targetId, examTitle: keyConfig.examTitle || resolvedName },
        questionPaper,
      });
      setActiveExamId(saved.id);
      setActiveExamFileName(saved.fileName);
      setActiveExamIsExisting(true);
      setActiveExamIsPublished(saved.isPublished);
      setExamSaveMessage({
        type: 'success',
        text: saved.isPublished
          ? `Saved "${saved.fileName}" & Published to Home`
          : `Saved "${saved.fileName}" as Draft`,
      });
      await Promise.all([refreshAdminExams(), refreshPublicExams()]);
    } catch (err) {
      setExamSaveMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save exam file.',
      });
    } finally {
      setIsSavingExam(false);
    }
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
    void refreshPublicExams();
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

  const enterAdminPortalSession = useCallback(() => {
    resetPenFillLock();
    brandTapTimesRef.current = [];
    setLockViolations(0);
    setLockWarningOpen(false);
    exitExamFullscreen();
    setPinModalOpen(false);
    setPinInput('');
    setPinError(null);
    if (window.location.hash.includes('key=')) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    setIsFromSharedLink(false);
    setExamActive(false);
    setEvaluation(null);
    setIsAdminPortal(true);
    setMode('setter');
    setSheetView('admin_home');
    setExamSaveMessage(null);
    setPrepSecondsLeft(null);
    setSecondsLeft(null);
  }, [exitExamFullscreen, resetPenFillLock]);

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifyingPin) return;
    setIsVerifyingPin(true);
    setPinError(null);
    try {
      const matchedGlobal = await verifyAdminPortalPassword(
        pinInput,
        adminPasswordRecord
      );
      const legacyPerExamPin =
        !adminPasswordRecord &&
        keyConfig.lockPin.trim() !== '' &&
        pinInput.trim() === keyConfig.lockPin.trim();
      if (matchedGlobal || legacyPerExamPin) {
        enterAdminPortalSession();
      } else {
        setPinError(
          adminPasswordRecord
            ? 'Incorrect Admin password. You can also unlock with your Admin Google account below.'
            : `Incorrect Secret Code. Default code is "${DEFAULT_ADMIN_PASSWORD}" if not changed yet.`
        );
      }
    } finally {
      setIsVerifyingPin(false);
    }
  };

  const handleUnlockWithGoogle = async () => {
    if (isUnlockingWithGoogle) return;
    setIsUnlockingWithGoogle(true);
    setPinError(null);
    try {
      if (auth.currentUser && auth.currentUser.email === ADMIN_EMAIL) {
        enterAdminPortalSession();
        return;
      }
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user.email === ADMIN_EMAIL) {
        enterAdminPortalSession();
      } else {
        await signOut(auth).catch(() => {});
        setPinError(
          `Signed-in account (${cred.user.email || 'unknown'}) is not the authorized Admin (${ADMIN_EMAIL}).`
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Google verification was cancelled or blocked.';
      if (msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setPinError(
          `Add "${host}" to Firebase Console > Authentication > Settings > Authorized domains to unlock via Google here, or sign in using your Admin Password.`
        );
      } else {
        setPinError(msg);
      }
    } finally {
      setIsUnlockingWithGoogle(false);
    }
  };

  const openChangeAdminPasswordModal = () => {
    setNewAdminPassword('');
    setConfirmAdminPassword('');
    setShowNewAdminPassword(false);
    setPasswordModalMessage(null);
    setPasswordModalOpen(true);
  };

  const handleSaveNewAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingAdminPassword) return;
    const trimmedNew = newAdminPassword.trim();
    const trimmedConfirm = confirmAdminPassword.trim();
    if (trimmedNew.length < 4) {
      setPasswordModalMessage({
        type: 'error',
        text: 'Choose a password with at least 4 characters.',
      });
      return;
    }
    if (trimmedNew !== trimmedConfirm) {
      setPasswordModalMessage({
        type: 'error',
        text: 'Passwords do not match. Please re-enter carefully.',
      });
      return;
    }
    setIsSavingAdminPassword(true);
    setPasswordModalMessage(null);
    try {
      const { record, syncedToCloud } = await saveCustomAdminPassword(trimmedNew);
      hasUnsyncedLocalPasswordRef.current = !syncedToCloud;
      setAdminPasswordRecord(record);
      setNewAdminPassword('');
      setConfirmAdminPassword('');
      setPasswordModalMessage({
        type: 'success',
        text: syncedToCloud
          ? 'Admin password updated and synced to cloud!'
          : 'Admin password updated on this browser. Sign in with Google in Admin Studio to sync across all devices.',
      });
    } catch (err) {
      setPasswordModalMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save new password.',
      });
    } finally {
      setIsSavingAdminPassword(false);
    }
  };

  const handleResetAdminPassword = async () => {
    if (isSavingAdminPassword) return;
    setIsSavingAdminPassword(true);
    setPasswordModalMessage(null);
    try {
      const { deletedFromCloud } = await resetAdminPasswordToDefault();
      hasUnsyncedLocalPasswordRef.current = false;
      setAdminPasswordRecord(null);
      setNewAdminPassword('');
      setConfirmAdminPassword('');
      setPasswordModalMessage({
        type: 'success',
        text: deletedFromCloud
          ? `Reset to default code (${DEFAULT_ADMIN_PASSWORD}) everywhere.`
          : `Reset to default code (${DEFAULT_ADMIN_PASSWORD}) on this browser.`,
      });
    } catch (err) {
      setPasswordModalMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to reset password.',
      });
    } finally {
      setIsSavingAdminPassword(false);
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
    <div className="min-h-screen flex flex-col bg-[#f5f5f4] text-slate-900">
      {/* Sleek Dark Ink Top Navigation Bar (hidden when printing) */}
      <header className="bg-[#111827] text-white border-b border-slate-800 no-print">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Wordmark (5-tap Admin Portal trigger when not in active exam) */}
          <button
            type="button"
            onClick={handleSecretBrandTap}
            onMouseDown={(e) => e.preventDefault()}
            className="text-sm sm:text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 select-none text-left bg-transparent border-0 py-2 pr-3 -ml-1 pl-1 touch-manipulation cursor-default"
          >
            SSC OMR Simulator
          </button>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav
            className="flex items-center gap-4 sm:gap-6 overflow-x-auto"
            aria-label="Primary Navigation"
          >
            {isAdminPortal ? (
              <>
                <button
                  type="button"
                  onClick={() => setSheetView('admin_home')}
                  className={`py-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sheetView === 'admin_home'
                      ? 'border-pink-500 text-white font-semibold'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Exam Files
                </button>
                <button
                  type="button"
                  onClick={() => setSheetView('omr')}
                  className={`py-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sheetView === 'omr'
                      ? 'border-pink-500 text-white font-semibold'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  OMR Sheet
                </button>
                <button
                  type="button"
                  onClick={() => setSheetView('question')}
                  className={`py-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sheetView === 'question'
                      ? 'border-pink-500 text-white font-semibold'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Question Paper{questionPaper.questions.length > 0 ? ` (${questionPaper.questions.length})` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setSheetView('split')}
                  className={`py-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sheetView === 'split'
                      ? 'border-pink-500 text-white font-semibold'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Split View
                </button>
              </>
            ) : isLiveExam || mode === 'result' ? (
              <>
                <button
                  type="button"
                  onClick={() => setSheetView('omr')}
                  className={`py-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sheetView === 'omr'
                      ? 'border-pink-500 text-white font-semibold'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lang === 'bn' ? 'ওএমআর শীট' : 'OMR Sheet'}
                </button>
                <button
                  type="button"
                  onClick={() => setSheetView('question')}
                  className={`py-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sheetView === 'question'
                      ? 'border-pink-500 text-white font-semibold'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lang === 'bn' ? 'প্রশ্নপত্র' : 'Question Paper'}
                </button>
                <button
                  type="button"
                  onClick={() => setSheetView('split')}
                  className={`py-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sheetView === 'split'
                      ? 'border-pink-500 text-white font-semibold'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lang === 'bn' ? 'পাশাপাশি দেখুন' : 'Split View'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setSheetView('home')}
                  className={`py-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sheetView === 'home'
                      ? 'border-pink-500 text-white font-semibold'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lang === 'bn' ? 'পরীক্ষার তালিকা' : 'Exams'}
                </button>
                <button
                  type="button"
                  onClick={() => setSheetView('omr')}
                  className={`py-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sheetView === 'omr'
                      ? 'border-pink-500 text-white font-semibold'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lang === 'bn' ? 'খালি ওএমআর শীট' : 'Blank OMR Sheet'}
                </button>
              </>
            )}
          </nav>

          {/* Zone 3: Language Switch + Primary Action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className="hidden sm:inline-flex items-center bg-slate-800 p-0.5 rounded border border-slate-700"
              role="group"
              aria-label="Select Language"
            >
              <button
                type="button"
                onClick={() => handleChangeLang('bn')}
                className={`px-2.5 py-1 text-xs font-bengali font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  lang === 'bn'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => handleChangeLang('en')}
                className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  lang === 'en'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                English
              </button>
            </div>

            {isAdminPortal ? (
              <button
                type="button"
                onClick={handleExitToHome}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Exit Admin
              </button>
            ) : isLiveExam ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-pink-300 whitespace-nowrap shrink-0">
                <Lock className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'লক করা পরীক্ষা' : 'Locked'}
              </span>
            ) : mode === 'result' ? (
              <button
                type="button"
                onClick={
                  sheetView === 'question'
                    ? handleDownloadQuestionPaperPdf
                    : handleDownloadOmrPdf
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                style={{ backgroundColor: '#D11479' }}
              >
                <Download className="w-3.5 h-3.5" />
                {sheetView === 'question' ? 'Paper PDF' : 'OMR PDF'}
              </button>
            ) : publishedExams.length > 0 ? (
              <button
                type="button"
                onClick={handleStartTopBarExam}
                disabled={loadingExamId !== null}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                style={{ backgroundColor: '#D11479' }}
              >
                {loadingExamId !== null ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {lang === 'bn' ? 'সর্বশেষ পরীক্ষা' : 'Start Latest'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSheetView('omr')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                style={{ backgroundColor: '#D11479' }}
              >
                <Eye className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'ওএমআর শীট' : 'Blank OMR'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Full-Width Attached Utility Strip for Blank OMR / Live Exam / Admin Sheet Editor */}
      {!isAdminPortal && !isLiveExam && mode !== 'result' && sheetView === 'omr' && (
        <div className="bg-white border-b border-slate-200 no-print">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              <strong className="text-slate-900 font-semibold">
                {lang === 'bn' ? 'খালি ওএমআর অনুশীলন:' : 'Blank OMR Sheet:'}
              </strong>{' '}
              {lang === 'bn'
                ? 'বৃত্ত ভরাট অনুশীলন করুন বা পিডিএফ ডাউনলোড করুন।'
                : 'Fill bubbles freely to practice or download a blank printable OMR.'}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSheetView('home')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer whitespace-nowrap"
              >
                <Home className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'পরীক্ষার তালিকা' : 'Back to Exams'}
              </button>
              <button
                type="button"
                onClick={handleDownloadOmrPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded cursor-pointer whitespace-nowrap"
                style={{ backgroundColor: '#D11479' }}
              >
                <Download className="w-3.5 h-3.5" />
                PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {isLiveExam && (
        <div className="bg-white border-b border-slate-200 no-print">
          <div className="max-w-[1480px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-slate-900">
                <Lock className="w-3.5 h-3.5 text-pink-700" />
                <span>{keyConfig.examTitle || 'SSC / HSC OMR Test'}</span>
              </div>

              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  lockViolations > 0 ? 'text-red-700' : 'text-emerald-800'
                }`}
              >
                {lockViolations > 0 ? (
                  <ShieldAlert className="w-3.5 h-3.5" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                Lock · {lockViolations}/2 Warnings
              </span>

              {isPrepActive ? (
                <>
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular font-bold px-2.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300">
                    <Clock className="w-3.5 h-3.5 text-amber-700" />
                    {lang === 'bn' ? 'ওএমআর তথ্য:' : 'OMR Registration:'}{' '}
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
                    Marked: <strong className="text-slate-900">{studentAnsweredCount}/{activeKeyCount}</strong>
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
                        ? 'সেট কোড ভরাট না করলে পরীক্ষা বাতিল হবে!'
                        : 'Fill Set Code or Exam Expelled!'}
                    </span>
                  )}
                </>
              )}

              {penFillingType && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-neutral-900 text-white font-mono-tabular text-[11px]">
                  <Loader2 className="w-3 h-3 animate-spin text-pink-400" />
                  {penFillingType === 'big'
                    ? 'Filling circle (1.395 s)...'
                    : 'Filling circle (1.078 s)...'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isFullscreenActive && (
                <button
                  type="button"
                  onClick={enterExamFullscreen}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded cursor-pointer whitespace-nowrap"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-pink-700" />
                  Lock Fullscreen
                </button>
              )}
              {isPrepActive && (
                <button
                  type="button"
                  onClick={handleClearStudentMetadata}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset IDs
                </button>
              )}
              <button
                type="button"
                disabled={isPrepActive}
                onClick={handleSubmitExam}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white rounded disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                style={{ backgroundColor: '#D11479' }}
              >
                <Send className="w-3.5 h-3.5" />
                Submit & Evaluate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <main
        className={`flex-1 w-full mx-auto px-4 sm:px-6 py-5 flex flex-col items-center ${
          sheetView === 'split'
            ? 'max-w-[1480px]'
            : sheetView === 'home' || sheetView === 'admin_home'
            ? 'max-w-6xl'
            : 'max-w-[920px]'
        }`}
      >
        <div
          className={`w-full flex flex-col items-center gap-4 ${
            sheetView === 'split'
              ? 'max-w-[1460px]'
              : sheetView === 'home' || sheetView === 'admin_home'
              ? 'max-w-5xl'
              : 'max-w-[760px]'
          }`}
        >
          {/* Mobile Language Toggle Row (only visible on very small screens) */}
          <div className="w-full flex sm:hidden items-center justify-end no-print">
            <div className="inline-flex items-center bg-white p-0.5 rounded border border-slate-200">
              <button
                type="button"
                onClick={() => handleChangeLang('bn')}
                className={`px-3 py-1 text-xs font-bengali font-semibold rounded cursor-pointer ${
                  lang === 'bn' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => handleChangeLang('en')}
                className={`px-3 py-1 text-xs font-semibold rounded cursor-pointer ${
                  lang === 'en' ? 'bg-slate-900 text-white' : 'text-slate-700'
                }`}
              >
                English
              </button>
            </div>
          </div>

          {/* Evaluation Result Summary Card (Only in Result Mode) */}
          {mode === 'result' && evaluation && (
            <div
              className={`w-full bg-white rounded-lg p-5 space-y-3 no-print border ${
                evaluation.isExpelled ? 'border-red-400' : 'border-slate-200'
              }`}
            >
              {evaluation.isExpelled && (
                <div className="flex items-center justify-between gap-3 bg-red-600 text-white rounded-md px-4 py-2.5 text-xs">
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

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-5">
                  <div>
                    <div className="text-xs text-slate-500">Obtained Score</div>
                    <div
                      className={`text-2xl font-mono-tabular font-bold ${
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
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {evaluation.correctCount} Right
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                      <XCircle className="w-3.5 h-3.5" />
                      {evaluation.wrongCount} Wrong
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-semibold text-amber-800">
                      {evaluation.unansweredCount} Blank
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span
                      className={`font-mono-tabular font-bold ${
                        evaluation.isExpelled ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {evaluation.isExpelled
                        ? 'EXPELLED'
                        : `Grade ${evaluation.grade} / GPA ${evaluation.gpa}`}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {questionPaper.questions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowQuestionAnswerMarks((p) => !p)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {showQuestionAnswerMarks ? 'Hide Key Marks' : 'Show Key Marks'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowResultDetails((p) => !p)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retake
                  </button>
                  {!isFromSharedLink && (
                    <button
                      type="button"
                      onClick={handleExitToHome}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      <Home className="w-3.5 h-3.5" />
                      Back to Home
                    </button>
                  )}
                </div>
              </div>

              {evaluation.setCodeWarning && (
                <div
                  className={`flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium border ${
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
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-3 border-t border-slate-200 max-h-48 overflow-y-auto text-xs">
                  {evaluation.details.map((item) => (
                    <div
                      key={item.questionNo}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded border ${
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

          {/* Translation Feedback Banners */}
          {(isTranslatingPaper || translationError) && (
            <div className="w-full flex flex-col gap-2 no-print">
              {isTranslatingPaper && (
                <div className="w-full flex items-center gap-2 bg-pink-50 border border-pink-200 text-pink-900 rounded-md px-3.5 py-2.5 text-xs font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-pink-700" />
                  <span>
                    {lang === 'bn'
                      ? 'প্রশ্নপত্র স্বয়ংক্রিয়ভাবে বাংলায় অনুবাদ করা হচ্ছে...'
                      : 'Translating question paper to English automatically...'}
                  </span>
                </div>
              )}

              {translationError && (
                <div className="w-full flex items-center justify-between gap-2 bg-red-50 border border-red-200 text-red-800 rounded-md px-3.5 py-2.5 text-xs">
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

          {/* Consolidated Admin Studio Control Deck (When Editing OMR / Question Paper / Split View) */}
          {isAdminPortal && mode === 'setter' && sheetView !== 'admin_home' && (
            <div className="w-full bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 no-print">
              {/* Row 1: Exam File Name, Publish Toggle, Edit Questions, Save, and Export Menu */}
              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
                  <div className="flex items-center gap-2 flex-1 min-w-[180px] max-w-sm">
                    <Cloud className="w-4 h-4 text-pink-700 shrink-0" />
                    <input
                      type="text"
                      value={activeExamFileName}
                      onChange={(e) => {
                        setActiveExamFileName(e.target.value);
                        setExamSaveMessage(null);
                      }}
                      aria-label="Exam File Name"
                      placeholder="Name this exam file..."
                      className="w-full px-2.5 py-1.5 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                    />
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={activeExamIsPublished}
                      onChange={(e) => setActiveExamIsPublished(e.target.checked)}
                      className="rounded border-slate-300 text-pink-700 focus:ring-pink-600"
                    />
                    <span>Publish to Public Home</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(!authUser || authUser.email !== ADMIN_EMAIL) && (
                    <button
                      type="button"
                      onClick={() => void handleSignInAdmin()}
                      disabled={isSigningIn}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      {isSigningIn ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      Sign in with Google
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      openQuestionEditor(
                        'edit',
                        questionPaper.questions[0]?.number ?? null
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {questionPaper.questions.length > 0 ? (
                      <Pencil className="w-3.5 h-3.5 text-pink-700" />
                    ) : (
                      <FilePlus2 className="w-3.5 h-3.5 text-pink-700" />
                    )}
                    {questionPaper.questions.length > 0 ? 'Edit Questions' : 'Add Questions'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSaveActiveExam()}
                    disabled={isSavingExam}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-md transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
                    style={{ backgroundColor: '#D11479' }}
                  >
                    {isSavingExam ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    {isSavingExam ? 'Saving...' : 'Save Exam'}
                  </button>

                  {/* Grouped Export, Print & Test Dropdown */}
                  <div className="relative" ref={exportMenuRef}>
                    <button
                      type="button"
                      onClick={() => setExportMenuOpen((p) => !p)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap cursor-pointer"
                    >
                      <span>More Actions</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>

                    {exportMenuOpen && (
                      <div className="absolute right-0 mt-1.5 w-56 bg-white border border-slate-200 rounded-lg shadow-lg py-1.5 z-40 text-xs">
                        {activeKeyCount > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setExportMenuOpen(false);
                                handleLockAndStartStudent();
                              }}
                              className="w-full px-3.5 py-2 text-left font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 text-pink-700" />
                              Preview as Student Test
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setExportMenuOpen(false);
                                void handleCopyShareLink();
                              }}
                              className="w-full px-3.5 py-2 text-left font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                            >
                              {copiedLink ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <ClipboardCopy className="w-3.5 h-3.5 text-slate-500" />
                              )}
                              {copiedLink ? 'Share Link Copied!' : 'Copy Direct Test Link'}
                            </button>
                            <div className="my-1 border-t border-slate-100" />
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            if (sheetView === 'question') {
                              void handleDownloadQuestionPaperPdf();
                            } else {
                              void handleDownloadOmrPdf();
                            }
                          }}
                          className="w-full px-3.5 py-2 text-left font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-slate-500" />
                          {sheetView === 'question' ? 'Download Paper (PDF)' : 'Download OMR (PDF)'}
                        </button>

                        {hasQuestions && (
                          <button
                            type="button"
                            onClick={() => {
                              setExportMenuOpen(false);
                              void handleDownloadAllFourSetsPdf();
                            }}
                            className="w-full px-3.5 py-2 text-left font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5 text-pink-700" />
                            Download All 4 Sets (PDF)
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            if (sheetView === 'question') {
                              void handleDownloadQuestionPaper();
                            } else {
                              void handleDownloadSheet();
                            }
                          }}
                          className="w-full px-3.5 py-2 text-left font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-slate-500" />
                          {sheetView === 'question' ? 'Download Paper (PNG)' : 'Download OMR (PNG)'}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            window.print();
                          }}
                          className="w-full px-3.5 py-2 text-left font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5 text-slate-500" />
                          Print Sheet
                        </button>

                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            openChangeAdminPasswordModal();
                          }}
                          className="w-full px-3.5 py-2 text-left font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-pink-700" />
                          Change Admin Password
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 2: Subject Code, 4 Shuffled Sets, and Auto-Translation (only on Question/Split view) */}
              {(sheetView === 'question' || sheetView === 'split') && (
                <div className="px-4 py-2.5 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                    <label
                      htmlFor="ssc-question-subject-select"
                      className="text-xs font-semibold text-slate-700 whitespace-nowrap"
                    >
                      Subject:
                    </label>
                    <select
                      id="ssc-question-subject-select"
                      value={questionPaper.meta.sscSubjectCode || ''}
                      onChange={(e) => handleSelectQuestionSubject(e.target.value)}
                      className="flex-1 min-w-[180px] max-w-xs px-2.5 py-1.5 text-xs font-bengali bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-600 cursor-pointer"
                    >
                      <option value="">
                        {lang === 'bn'
                          ? '— বিষয় বাছাই করুন —'
                          : '— Select SSC Subject —'}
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

                  <div className="flex flex-wrap items-center gap-2.5">
                    {hasQuestions && (
                      <div className="flex items-center gap-1.5">
                        <div
                          className="inline-flex items-center bg-slate-200/70 p-0.5 rounded-md"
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
                              className={`px-2 py-1 text-xs font-bengali font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                                previewSetCode === setIdx
                                  ? 'bg-white text-pink-700 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {lang === 'bn' ? `সেট ${letters[setIdx]}` : `Set ${letters[setIdx]}`}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={handleReshuffleSets}
                          title="Re-shuffle the 4 question sets"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <Shuffle className="w-3.5 h-3.5" />
                          Reshuffle
                        </button>
                      </div>
                    )}

                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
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
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-pink-800 bg-pink-50 hover:bg-pink-100 border border-pink-200 rounded-md disabled:opacity-50 cursor-pointer whitespace-nowrap"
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
              )}

              {/* Row 3 (Conditional): Save Status Feedback */}
              {examSaveMessage && (
                <div
                  className={`px-4 py-2 text-xs flex items-center gap-2 ${
                    examSaveMessage.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-red-50 text-red-800'
                  }`}
                >
                  {examSaveMessage.type === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{examSaveMessage.text}</span>
                </div>
              )}
            </div>
          )}

          {/* Public Home: Direct, Table-First Exam Directory (Zero sample clutter or empty hero padding) */}
          {sheetView === 'home' && !isAdminPortal && !isLiveExam && mode !== 'result' ? (
            <div className="w-full space-y-4">
              {/* Compact Inline Top Bar */}
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-1">
                <div>
                  <h1
                    onClick={handleSecretBrandTap}
                    className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 select-none cursor-default inline-block"
                  >
                    {lang === 'bn' ? 'প্রকাশিত পরীক্ষার তালিকা' : 'Available Exam Papers'}
                  </h1>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {lang === 'bn'
                      ? 'যেকোনো প্রশ্নপত্র নির্বাচন করে ওএমআর শীটে সরাসরি পরীক্ষা দিন।'
                      : 'Choose any published exam paper below to begin your timed OMR test.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={examSearchQuery}
                      onChange={(e) => setExamSearchQuery(e.target.value)}
                      placeholder={
                        lang === 'bn'
                          ? 'নাম বা কোড খুঁজুন...'
                          : 'Search exam or code...'
                      }
                      className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-pink-600 w-48 sm:w-56"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshPublicExams()}
                    disabled={isLoadingPublicExams}
                    title="Refresh exam list"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        isLoadingPublicExams ? 'animate-spin' : ''
                      }`}
                    />
                    {lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetView('omr')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'খালি ওএমআর' : 'Blank OMR'}
                  </button>
                </div>
              </div>

              {/* Clean Bordered Directory Table */}
              <section className="w-full bg-white border border-slate-200 rounded-md overflow-hidden">
                <div className="hidden sm:grid sm:grid-cols-12 items-center px-5 py-2.5 bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <div className="col-span-1">#</div>
                  <div className="col-span-5">
                    {lang === 'bn' ? 'পরীক্ষা ও বিষয়' : 'Exam & Subject'}
                  </div>
                  <div className="col-span-4">
                    {lang === 'bn' ? 'নিয়ম ও সময়' : 'Format & Rules'}
                  </div>
                  <div className="col-span-2 text-right">
                    {lang === 'bn' ? 'অ্যাকশন' : 'Action'}
                  </div>
                </div>

                {publicExamsError && (
                  <div className="m-4 flex items-center justify-between gap-2 bg-red-50 border border-red-200 text-red-800 rounded px-4 py-2.5 text-xs">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{publicExamsError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshPublicExams()}
                      className="font-semibold underline cursor-pointer shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {isLoadingPublicExams ? (
                  <div className="flex items-center justify-center gap-2.5 py-12 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin text-pink-700" />
                    <span>
                      {lang === 'bn'
                        ? 'প্রশ্নপত্রের তালিকা লোড হচ্ছে...'
                        : 'Loading exam papers...'}
                    </span>
                  </div>
                ) : (
                  (() => {
                    const q = examSearchQuery.trim().toLowerCase();
                    const filtered = q
                      ? publishedExams.filter(
                          (ex) =>
                            ex.fileName.toLowerCase().includes(q) ||
                            ex.subjectName.toLowerCase().includes(q) ||
                            ex.subjectCode.toLowerCase().includes(q)
                        )
                      : publishedExams;

                    if (filtered.length === 0) {
                      return (
                        <div className="py-12 px-6 text-center space-y-1.5">
                          <div className="text-sm font-semibold text-slate-800">
                            {publishedExams.length === 0
                              ? lang === 'bn'
                                ? 'এখনো কোনো প্রশ্নপত্র প্রকাশ করা হয়নি'
                                : 'No exam papers published yet'
                              : lang === 'bn'
                              ? 'কোনো মিল খুঁজে পাওয়া যায়নি'
                              : 'No matching exams found'}
                          </div>
                          <p className="text-xs text-slate-500 max-w-md mx-auto">
                            {publishedExams.length === 0
                              ? lang === 'bn'
                                ? 'অ্যাডমিন পোর্টাল থেকে প্রশ্নপত্র তৈরি ও প্রকাশ করলে তা এখানে দেখা যাবে।'
                                : 'Published exams created in the Admin Portal will appear right here.'
                              : lang === 'bn'
                              ? 'অন্য কোনো নাম বা বিষয় কোড দিয়ে খুঁজুন।'
                              : 'Try searching with another exam name or subject code.'}
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div className="divide-y divide-slate-200">
                        {filtered.map((ex, idx) => {
                          const isOpening = loadingExamId === ex.id;
                          return (
                            <div
                              key={ex.id}
                              className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-12 items-center gap-3 hover:bg-slate-50/75 transition-colors"
                            >
                              <div className="hidden sm:block sm:col-span-1 text-xs font-mono-tabular font-semibold text-slate-400">
                                {String(idx + 1).padStart(2, '0')}
                              </div>

                              <div className="sm:col-span-5 min-w-0 space-y-0.5">
                                <h3 className="text-sm font-bold text-slate-900 font-bengali truncate">
                                  {ex.fileName}
                                </h3>
                                {(ex.subjectName || ex.subjectCode) && (
                                  <div className="text-xs text-slate-600 font-bengali truncate">
                                    {ex.subjectName}
                                    {ex.subjectName && ex.subjectCode ? ' · ' : ''}
                                    {ex.subjectCode ? (
                                      <span className="font-mono-tabular text-slate-500">
                                        Code {ex.subjectCode}
                                      </span>
                                    ) : null}
                                  </div>
                                )}
                              </div>

                              <div className="sm:col-span-4 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 font-mono-tabular">
                                <span className="font-semibold text-slate-800">
                                  {ex.questionCount} MCQs (4 Sets)
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {ex.durationMinutes > 0
                                    ? `${ex.durationMinutes}m + 2m ID`
                                    : 'Untimed'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {ex.negativeMark > 0
                                    ? `-${ex.negativeMark}`
                                    : lang === 'bn'
                                    ? 'নেগেটিভ নেই'
                                    : 'No neg'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-bengali">
                                  {ex.lang === 'bn' ? 'বাংলা' : 'EN'}
                                </span>
                              </div>

                              <div className="sm:col-span-2 flex sm:justify-end">
                                <button
                                  type="button"
                                  disabled={loadingExamId !== null}
                                  onClick={() => void handleStartCloudExam(ex)}
                                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded transition-colors shrink-0 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                                  style={{ backgroundColor: '#D11479' }}
                                >
                                  {isOpening ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : null}
                                  <span>
                                    {isOpening
                                      ? lang === 'bn'
                                        ? 'লোড হচ্ছে...'
                                        : 'Opening...'
                                      : lang === 'bn'
                                      ? 'শুরু করুন'
                                      : 'Start Exam'}
                                  </span>
                                  {!isOpening && <ArrowRight className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()
                )}
              </section>

              {/* Slim 1-Line Exam Rules Footnote (Unboxed, never steals space) */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
                <span>
                  {lang === 'bn'
                    ? '১. প্রশ্ন খোলার আগে ২ মিনিট রোল/রেজিস্ট্রেশন ওএমআর পূরণ  ·  ২. একবার উত্তর ভরাট করলে পরিবর্তন করা যাবে না  ·  ৩. পরীক্ষা চলাকালীন ট্যাব পরিবর্তন নিষিদ্ধ'
                    : '1. 2-min OMR ID fill before questions open  ·  2. Ink bubbles lock permanently on tap  ·  3. Leaving the exam tab expels the test'}
                </span>
                <span className="font-mono-tabular">OMR Engine: 1.395 s / 1.078 s</span>
              </div>
            </div>
          ) : isAdminPortal && sheetView === 'admin_home' ? (
            /* Admin Home: Sleek Studio Workbench */
            <div className="w-full space-y-4">
              {/* Inline Account & Title Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-1 border-b border-slate-200/80">
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-slate-900">
                    Admin Studio
                  </h1>
                  <p className="text-xs text-slate-600">
                    Create exam files, add questions, and publish tests to Public Home.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={openChangeAdminPasswordModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-pink-700" />
                    <span>
                      {adminPasswordRecord ? 'Change Password' : 'Set Admin Password'}
                    </span>
                  </button>

                  {!authReady ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Checking account...
                    </span>
                  ) : !authUser ? (
                    <button
                      type="button"
                      onClick={() => void handleSignInAdmin()}
                      disabled={isSigningIn}
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white rounded cursor-pointer whitespace-nowrap"
                      style={{ backgroundColor: '#D11479' }}
                    >
                      {isSigningIn ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      Sign in with Google
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                          authUser.email === ADMIN_EMAIL
                            ? 'text-emerald-800'
                            : 'text-amber-800'
                        }`}
                      >
                        <ShieldCheck className="w-4 h-4" />
                        {authUser.email}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSignOutAdmin()}
                        className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded cursor-pointer whitespace-nowrap"
                      >
                        Sign Out
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {authUser && authUser.email !== ADMIN_EMAIL && (
                <div className="flex items-center gap-2 bg-amber-50 border border-amber-300 text-amber-900 rounded px-4 py-2 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Signed in as <strong>{authUser.email}</strong>. Saving or deleting cloud exam files requires the admin account (<strong>{ADMIN_EMAIL}</strong>).
                  </span>
                </div>
              )}

              {authError && (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-800 rounded px-4 py-2 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}

              {/* 2-Column Studio Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left Column: Create New Exam File Form */}
                <form
                  onSubmit={handleCreateNewExamFile}
                  className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-4 space-y-3.5"
                >
                  <div className="border-b border-slate-200 pb-2.5">
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Plus className="w-4 h-4 text-pink-700" />
                      New Exam File
                    </h2>
                  </div>

                  <div className="space-y-3.5 text-xs">
                    <div className="space-y-1">
                      <label
                        htmlFor="new-exam-file-name"
                        className="block font-semibold text-slate-700"
                      >
                        Exam File Name
                      </label>
                      <input
                        id="new-exam-file-name"
                        type="text"
                        required
                        value={newExamFileName}
                        onChange={(e) => setNewExamFileName(e.target.value)}
                        placeholder="e.g. SSC Physics Chapter 4 Test"
                        className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="new-exam-subject"
                        className="block font-semibold text-slate-700"
                      >
                        SSC Subject & Code (Optional)
                      </label>
                      <select
                        id="new-exam-subject"
                        value={newExamSubjectCode}
                        onChange={(e) => setNewExamSubjectCode(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs font-bengali bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600 cursor-pointer"
                      >
                        <option value="">— Custom / General Exam —</option>
                        {SSC_GROUP_ORDER.map((group) => (
                          <optgroup key={group} label={SSC_GROUP_LABELS[group][newExamLang]}>
                            {SSC_SUBJECTS.filter((s) => s.group === group).map((sub) => (
                              <option key={sub.code} value={sub.code}>
                                {formatSscSubjectOptionLabel(sub, newExamLang)}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="space-y-1">
                        <label className="block font-semibold text-slate-700">Language</label>
                        <select
                          value={newExamLang}
                          onChange={(e) =>
                            setNewExamLang(e.target.value === 'en' ? 'en' : 'bn')
                          }
                          className="w-full px-2 py-2 text-xs bg-slate-50 border border-slate-300 rounded-md cursor-pointer"
                        >
                          <option value="bn">বাংলা</option>
                          <option value="en">English</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block font-semibold text-slate-700">Time (min)</label>
                        <input
                          type="number"
                          min={0}
                          max={300}
                          value={newExamDuration}
                          onChange={(e) => setNewExamDuration(Number(e.target.value) || 0)}
                          className="w-full px-2 py-2 text-xs font-mono-tabular bg-slate-50 border border-slate-300 rounded-md"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block font-semibold text-slate-700">Neg. Mark</label>
                        <input
                          type="number"
                          min={0}
                          max={5}
                          step={0.25}
                          value={newExamNegativeMark}
                          onChange={(e) =>
                            setNewExamNegativeMark(Number(e.target.value) || 0)
                          }
                          className="w-full px-2 py-2 text-xs font-mono-tabular bg-slate-50 border border-slate-300 rounded-md"
                        />
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none pt-1">
                      <input
                        type="checkbox"
                        checked={newExamPublishImmediately}
                        onChange={(e) => setNewExamPublishImmediately(e.target.checked)}
                        className="rounded border-slate-300 text-pink-700 focus:ring-pink-600"
                      />
                      <span>Show on Public Home when saved</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white rounded-md cursor-pointer"
                    style={{ backgroundColor: '#D11479' }}
                  >
                    <FilePlus2 className="w-4 h-4" />
                    <span>Create Exam & Add Questions</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </form>

                {/* Right Column: Saved Cloud Exam Files List */}
                <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <h2 className="text-sm font-bold text-slate-900">
                        Saved Exam Files
                      </h2>
                      <span className="text-xs font-mono-tabular text-slate-500">
                        {adminExams.length} {adminExams.length === 1 ? 'file' : 'files'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => void refreshAdminExams()}
                      disabled={!authUser || isLoadingAdminExams}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          isLoadingAdminExams ? 'animate-spin' : ''
                        }`}
                      />
                      Refresh
                    </button>
                  </div>

                  {adminExamsError && (
                    <div className="mx-5 my-3 flex items-center gap-2 bg-red-50 border border-red-200 text-red-800 rounded-md px-3 py-2 text-xs">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{adminExamsError}</span>
                    </div>
                  )}

                  {!authUser ? (
                    <div className="text-xs text-slate-500 py-12 px-6 text-center">
                      Sign in with Google above to view, edit, publish, or delete your saved cloud exam files.
                    </div>
                  ) : isLoadingAdminExams ? (
                    <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin text-pink-700" />
                      Loading your saved exam files...
                    </div>
                  ) : adminExams.length === 0 ? (
                    <div className="text-xs text-slate-500 py-12 px-6 text-center">
                      No saved exam files yet. Create your first exam file on the left.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {adminExams.map((ex) => {
                        const isBusy = busyExamActionId === ex.id;
                        const isCurrent = activeExamId === ex.id;
                        return (
                          <div
                            key={ex.id}
                            className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 ${
                              isCurrent ? 'bg-pink-50/40' : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-slate-900 font-bengali truncate">
                                  {ex.fileName}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                                    ex.isPublished ? 'text-emerald-700' : 'text-slate-500'
                                  }`}
                                >
                                  <Globe className="w-3 h-3" />
                                  {ex.isPublished ? 'Published' : 'Draft'}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 font-mono-tabular">
                                {ex.subjectName && (
                                  <>
                                    <span className="font-bengali text-slate-600">
                                      {ex.subjectName}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                  </>
                                )}
                                {ex.subjectCode && (
                                  <>
                                    <span>Code {ex.subjectCode}</span>
                                    <span aria-hidden="true">·</span>
                                  </>
                                )}
                                <span>{ex.questionCount} Qs</span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {ex.durationMinutes > 0
                                    ? `${ex.durationMinutes} min`
                                    : 'Untimed'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-bengali">
                                  {ex.lang === 'bn' ? 'বাংলা' : 'English'}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleEditCloudExam(ex)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                style={{ backgroundColor: '#D11479' }}
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleTogglePublishCloudExam(ex)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                {ex.isPublished ? 'Unpublish' : 'Publish'}
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleStartCloudExam(ex)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                <Play className="w-3 h-3" />
                                Test
                              </button>

                              {confirmDeleteExamId === ex.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleDeleteCloudExam(ex.id)}
                                    className="px-2 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setConfirmDeleteExamId(null)}
                                    className="px-2 py-1.5 text-xs font-semibold text-slate-700 bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteExamId(ex.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 border border-red-200 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Delete
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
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
            <div className="flex items-center justify-between gap-2 text-slate-900">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-pink-700" />
                <h3 className="text-sm font-bold">Admin Portal Access</h3>
              </div>
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                aria-label="Close"
                className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Enter your Admin password to open Admin Studio and manage, edit, or delete exam papers.
            </p>
            <form onSubmit={(e) => void handleVerifyPin(e)} className="space-y-3">
              <div className="relative">
                <input
                  type={pinShowPassword ? 'text' : 'password'}
                  autoFocus
                  value={pinInput}
                  onChange={(e) => {
                    setPinInput(e.target.value);
                    if (pinError) setPinError(null);
                  }}
                  placeholder={
                    adminPasswordRecord
                      ? 'Enter your chosen Admin password'
                      : 'Enter Secret Code'
                  }
                  className="w-full pl-3 pr-9 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                />
                <button
                  type="button"
                  onClick={() => setPinShowPassword((p) => !p)}
                  aria-label={pinShowPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {pinShowPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {!adminPasswordRecord && (
                <p className="text-[11px] text-slate-500">
                  First-time default code:{' '}
                  <code className="px-1.5 py-0.5 bg-slate-100 rounded text-slate-800 font-semibold">
                    {DEFAULT_ADMIN_PASSWORD}
                  </code>{' '}
                  (you can change it inside Admin Studio).
                </p>
              )}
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
                  disabled={isVerifyingPin}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-md cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: '#D11479' }}
                >
                  {isVerifyingPin ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  Open Admin Portal
                </button>
              </div>
            </form>

            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="text-[11px] text-slate-500 text-center">
                Forgot password or want quick owner verification?
              </div>
              <button
                type="button"
                disabled={isUnlockingWithGoogle}
                onClick={() => void handleUnlockWithGoogle()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-md cursor-pointer disabled:opacity-60"
              >
                {isUnlockingWithGoogle ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-pink-700" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-pink-700" />
                )}
                {authUser?.email === ADMIN_EMAIL
                  ? `Continue as ${ADMIN_EMAIL}`
                  : 'Unlock with Admin Google Account'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Admin Portal Password Modal */}
      {passwordModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-2 text-slate-900">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-pink-700" />
                <h3 className="text-sm font-bold">Admin Portal Password</h3>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                aria-label="Close"
                className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs bg-slate-50 border border-slate-200 rounded px-3 py-2 text-slate-700">
              {adminPasswordRecord ? (
                <span>
                  Status: <strong className="text-emerald-800">Custom password active</strong>{' '}
                  {adminPasswordRecord.source === 'cloud'
                    ? '(synced across all devices).'
                    : '(saved on this browser — sign in with Google in Admin Studio to sync to cloud).'}
                </span>
              ) : (
                <span>
                  Status: <strong className="text-amber-800">Default code active</strong> (
                  <code className="font-semibold">{DEFAULT_ADMIN_PASSWORD}</code>). Choose your own custom password below.
                </span>
              )}
            </div>

            <form onSubmit={(e) => void handleSaveNewAdminPassword(e)} className="space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="new-admin-password-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  New Admin Password
                </label>
                <div className="relative">
                  <input
                    id="new-admin-password-input"
                    type={showNewAdminPassword ? 'text' : 'password'}
                    autoFocus
                    minLength={4}
                    maxLength={64}
                    required
                    value={newAdminPassword}
                    onChange={(e) => {
                      setNewAdminPassword(e.target.value);
                      if (passwordModalMessage) setPasswordModalMessage(null);
                    }}
                    placeholder="Choose any password (min 4 chars)"
                    className="w-full pl-3 pr-9 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewAdminPassword((p) => !p)}
                    aria-label={showNewAdminPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showNewAdminPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="confirm-admin-password-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Confirm New Password
                </label>
                <input
                  id="confirm-admin-password-input"
                  type={showNewAdminPassword ? 'text' : 'password'}
                  minLength={4}
                  maxLength={64}
                  required
                  value={confirmAdminPassword}
                  onChange={(e) => {
                    setConfirmAdminPassword(e.target.value);
                    if (passwordModalMessage) setPasswordModalMessage(null);
                  }}
                  placeholder="Re-enter your chosen password"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-pink-600"
                />
              </div>

              {passwordModalMessage && (
                <div
                  className={`flex items-center gap-2 rounded px-3 py-2 text-xs font-medium ${
                    passwordModalMessage.type === 'success'
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border border-red-200 text-red-700'
                  }`}
                >
                  {passwordModalMessage.type === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{passwordModalMessage.text}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {adminPasswordRecord ? (
                  <button
                    type="button"
                    disabled={isSavingAdminPassword}
                    onClick={() => void handleResetAdminPassword()}
                    className="px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 rounded cursor-pointer disabled:opacity-50"
                  >
                    Reset to Default
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPasswordModalOpen(false)}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingAdminPassword}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-md cursor-pointer disabled:opacity-60"
                    style={{ backgroundColor: '#D11479' }}
                  >
                    {isSavingAdminPassword ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    Save Password
                  </button>
                </div>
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
