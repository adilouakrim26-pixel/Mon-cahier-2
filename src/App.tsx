/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteUser,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  auth,
  browserPopupRedirectResolver,
  formatFriendlyAuthError,
  formatFriendlyFirestoreError,
  googleProvider,
  isAdminUser,
  testFirestoreConnection,
} from './lib/firebase';
import {
  deleteStudentFirestoreData,
  ensureUserProfile,
  fetchAllPublicData,
  fetchMetadataOnly,
  fetchQuestionsBank,
  fetchStudentCount,
  fetchSyncConfig,
  fetchUserAttempts,
  saveAttemptIdempotent,
  saveDraftQuizProgress,
  syncUserActivityTelemetry,
  toggleLessonCompletion,
  updateUserProfileDetails,
} from './lib/firestoreData';
import {
  detectReadableDeviceLabel,
  readLocalStudySeconds,
  writeLocalStudySeconds,
} from './lib/deviceTelemetry';
import {
  clearSyncQueue,
  enqueueSaveAttempt,
  enqueueToggleLesson,
  enqueueUpdateProfile,
  flushSyncQueue,
  getSyncQueueSummary,
  makeAttemptDocId,
} from './lib/syncQueue';
import {
  fetchAppUpdateConfig,
  isValidHttpsUrl,
  saveLessonsOrder,
  saveModulesOrder,
  type AppUpdateConfig,
} from './lib/adminOps';
import {
  APP_VERSION_CODE,
  readDismissedUpdateCode,
  saveDismissedUpdateCode,
} from './lib/appVersion';
import {
  clearQuotaBackoff,
  clearUserCache,
  isQuotaBackoffActive,
  listCachedPdfLessonIds,
  readCachedAttempts,
  readCachedProfile,
  readCachedStudyBundle,
  readLastLessonId,
  readLastSyncTimestamp,
  saveLastLessonId,
  saveLastSyncTimestamp,
  setQuotaBackoff,
  writeCachedAttempts,
  writeCachedProfile,
  writeCachedStudyBundle,
} from './lib/localCache';
import { lessonMatchesModule } from './lib/firestoreData';
import { cacheLessonForOffline } from './lib/lessonActions';
import { computeOfflineStats, lessonHasPdfSource } from './lib/offlineStatus';
import {
  clearActiveQuizDraft,
  clearAllStudentLocalState,
  computeDailyReviewSuggestions,
  dismissReviewToday,
  markOnboardingSeen,
  markQuestionsSeen,
  prioritizeQuestions,
  pushRecentItem,
  readActiveQuizDraft,
  readAllLessonPageProgress,
  readBookmarks,
  readDarijaLabelsEnabled,
  readDismissedReviewsToday,
  readExercisePrefs,
  readMasteredQuestionIds,
  readMistakes,
  readOnboardingSeen,
  readPendingSync,
  readPinnedModuleIds,
  readReaderPrefs,
  readRecentItems,
  readSeenQuestionCounts,
  readSharedQuizProgressMap,
  recordMistakeResults,
  removeBookmarkById,
  saveActiveQuizDraft,
  saveDarijaLabelsEnabled,
  saveLessonPageProgress,
  saveReaderPrefs,
  saveSharedQuizProgressEntry,
  selectSmartQuestions,
  setPendingSync,
  togglePageBookmark,
  togglePinnedModuleId,
  toggleQuestionBookmark,
  updateMasteredQuestionsFromOutcomes,
  type ActiveQuizDraft,
  type BookmarkEntry,
  type LessonPageProgress,
  type MistakeEntry,
  type ReaderPrefs,
  type RecentItem,
  type SharedQuizProgressEntry,
} from './lib/studentState';
import { formatMoroccanGrade } from './lib/sanitize';
import {
  createSharedQuiz,
  deleteSharedQuiz,
  fetchSharedQuizzes,
  getCachedSharedQuizzes,
  makeSharedQuizId,
} from './lib/sharedQuizzes';
import { DEFAULT_TRACK, normalizeTrack } from './lib/tracks';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useBackHandler } from './hooks/useBackHandler';
import { usePersonalPreferences } from './hooks/usePersonalPreferences';
import {
  readAiGeneratorState,
  runAiQcuBatch,
  shouldRunAppOpenTrigger,
  shouldRunNightlyTrigger,
  writeAiGeneratorState,
  type AiGeneratorState,
  type AiTriggerKind,
} from './lib/aiGenerator';
import type {
  ActiveQuizSession,
  AppConfigSync,
  AttemptRecord,
  CourseModule,
  ExamDef,
  Lesson,
  NavTab,
  Question,
  QuizDef,
  SharedQuizRecord,
  UserProfile,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { NavigationShell } from './components/NavigationShell';
import { SettingsSheet } from './components/SettingsSheet';
import { QuizBuilderSheet } from './components/QuizBuilderSheet';
import { ModulesView } from './components/ModulesView';
import { CourseReaderView } from './components/CourseReaderView';
import { PolycopsView } from './components/PolycopsView';
import { QcmHubView } from './components/QcmHubView';
import { QuizPlayer } from './components/QuizPlayer';
import { OnboardingModal } from './components/OnboardingModal';
import type { SearchTarget } from './components/GlobalSearchBar';
import { LanguageProvider } from './hooks/useLanguage';
import { FermiliSplashMorph } from './components/FermiliLogo';
import { QuickLessonQuizSheet } from './components/QuickLessonQuizSheet';
import { TriSpinLoader, VerifyCheckIcon } from './components/MicroMotions';
import type { AvatarPresetId } from './lib/avatars';
import { maybeFireLocalStudyReminder } from './lib/reminders';

// Lazy-load AdminView so student devices never download Admin bundles
const AdminView = lazy(() =>
  import('./components/AdminView').then((m) => ({ default: m.AdminView }))
);

const METADATA_TTL_MS = 6 * 60 * 60 * 1000; // 6h silent refresh when version unchanged
const FALLBACK_FULL_TTL_MS = 24 * 60 * 60 * 1000; // 24h fallback if app_config/sync absent

function MonCahierApp() {
  const pwa = usePWAInstall();
  const isOnline = useOnlineStatus();
  const themeTimerRef = useRef<number | null>(null);

  // Theme, reading language, text size, motion preferences
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('mc_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });
  const [showArabicTips, setShowArabicTips] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mc_ar_tips') !== 'off';
    } catch {
      return true;
    }
  });
  const [largeText, setLargeText] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mc_text_size') === 'large';
    } catch {
      return false;
    }
  });
  const [motionEnabled, setMotionEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mc_motion') !== 'off';
    } catch {
      return true;
    }
  });

  // Auth state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  // Study data (hydrated instantly from IndexedDB device cache)
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [quizzes, setQuizzes] = useState<QuizDef[]>([]);
  const [exams, setExams] = useState<ExamDef[]>([]);
  const [syncConfig, setSyncConfig] = useState<AppConfigSync | null>(null);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [studentCount, setStudentCount] = useState<number | null>(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [hasHydrated, setHasHydrated] = useState(false);
  const [cachedOfflineIds, setCachedOfflineIds] = useState<Set<string>>(() => new Set());
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(() => readLastSyncTimestamp());
  const [syncing, setSyncing] = useState(false);
  const [syncConfirmed, setSyncConfirmed] = useState(false);
  const syncConfirmedTimerRef = useRef<number | null>(null);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [toast, setToast] = useState<{
    message: string;
    undoLabel?: string;
    onUndo?: () => void;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Navigation & overlays (allowlisted PWA shortcut support; never 'admin' via URL)
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    try {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t === 'qcm' || t === 'polycops' || t === 'modules') return t;
    } catch {
      // ignore
    }
    return 'modules';
  });
  const [courseSubView, setCourseSubView] = useState<'modules' | 'reader'>('modules');
  const [courseModuleId, setCourseModuleId] = useState<string>('all');
  const [pendingLessonId, setPendingLessonId] = useState<string | null>(null);
  const [openReaderOnJump, setOpenReaderOnJump] = useState(false);
  const [lastLessonId, setLastLessonId] = useState<string | null>(() => readLastLessonId());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSubView, setSettingsSubView] = useState<'main' | 'profile'>('main');
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderLessonId, setBuilderLessonId] = useState<string | undefined>(undefined);
  const [builderModuleId, setBuilderModuleId] = useState<string | undefined>(undefined);
  const [quickQuizLesson, setQuickQuizLesson] = useState<Lesson | null>(null);
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    try {
      if (sessionStorage.getItem('fermili_splash_done') === '1') return false;
      return true;
    } catch {
      return false;
    }
  });
  const handleSplashDone = useCallback(() => {
    setShowSplash(false);
    try {
      sessionStorage.setItem('fermili_splash_done', '1');
    } catch {
      // ignore
    }
  }, []);
  const [activeSession, setActiveSession] = useState<ActiveQuizSession | null>(null);
  const [activeDraftSeed, setActiveDraftSeed] = useState<{
    answers: Record<string, number[]>;
    idkIds: string[];
    submitted?: boolean;
    questionId?: string;
  } | null>(null);
  const [quizReturnContext, setQuizReturnContext] = useState<{
    session: ActiveQuizSession;
    answers: Record<string, number[]>;
    idkIds: string[];
    submitted: boolean;
    questionId?: string;
  } | null>(null);
  const [activeQuizDraft, setActiveQuizDraft] = useState<ActiveQuizDraft | null>(null);
  const [lessonPages, setLessonPages] = useState<Record<string, LessonPageProgress>>({});
  const [readerPrefs, setReaderPrefs] = useState<ReaderPrefs>(() => readReaderPrefs('anon'));
  const [mistakes, setMistakes] = useState<Record<string, MistakeEntry>>({});
  const [masteredIds, setMasteredIds] = useState<Set<string>>(() => new Set());
  const [sharedQuizzes, setSharedQuizzes] = useState<SharedQuizRecord[]>(() =>
    getCachedSharedQuizzes()
  );
  const [sharedQuizProgress, setSharedQuizProgress] = useState<
    Record<string, SharedQuizProgressEntry>
  >({});
  const [seenCounts, setSeenCounts] = useState<Record<string, number>>({});
  const [recentItems, setRecentItems] = useState<RecentItem[]>([]);
  const [pinnedModuleIds, setPinnedModuleIds] = useState<string[]>([]);
  const [dismissedToday, setDismissedToday] = useState<Set<string>>(() => new Set());
  const [bookmarks, setBookmarks] = useState<BookmarkEntry[]>([]);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [darijaLabels, setDarijaLabels] = useState<boolean>(() => readDarijaLabelsEnabled());
  const [hasPendingSync, setHasPendingSync] = useState(false);
  const [syncQueueCount, setSyncQueueCount] = useState(0);
  const [syncQueueError, setSyncQueueError] = useState<string | null>(null);
  const [updateNotice, setUpdateNotice] = useState<AppUpdateConfig | null>(null);
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const [moduleDownloadState, setModuleDownloadState] = useState<{
    moduleId: string;
    done: number;
    total: number;
    failed: number;
    running: boolean;
  } | null>(null);
  const moduleDownloadAbortRef = useRef<AbortController | null>(null);
  const [aiState, setAiState] = useState<AiGeneratorState>(() => readAiGeneratorState());
  const [aiRunning, setAiRunning] = useState(false);
  const aiStateRef = useRef<AiGeneratorState>(aiState);
  const aiRunningRef = useRef(false);
  const appOpenCheckedRef = useRef(false);
  const tabScrollRef = useRef<Record<NavTab, number>>({
    modules: 0,
    qcm: 0,
    polycops: 0,
    admin: 0,
  });
  aiStateRef.current = aiState;

  const adminAccess = useMemo(() => isAdminUser(user), [user]);
  const personalPrefs = usePersonalPreferences(user?.uid || '');

  // Hydrate per-student offline state whenever the signed-in user changes
  useEffect(() => {
    const uid = user?.uid;
    if (!uid) {
      setActiveQuizDraft(null);
      setActiveDraftSeed(null);
      setLessonPages({});
      setMistakes({});
      setMasteredIds(new Set());
      setSharedQuizProgress({});
      setSeenCounts({});
      setRecentItems([]);
      setPinnedModuleIds([]);
      setDismissedToday(new Set());
      setBookmarks([]);
      setHasPendingSync(false);
      setSyncQueueCount(0);
      setSyncQueueError(null);
      setOnboardingOpen(false);
      return;
    }
    setActiveQuizDraft(readActiveQuizDraft(uid));
    setLessonPages(readAllLessonPageProgress(uid));
    setReaderPrefs(readReaderPrefs(uid));
    setMistakes(readMistakes(uid));
    setMasteredIds(new Set(readMasteredQuestionIds(uid)));
    setSharedQuizProgress(readSharedQuizProgressMap(uid));
    setSeenCounts(readSeenQuestionCounts(uid));
    setRecentItems(readRecentItems(uid));
    setPinnedModuleIds(readPinnedModuleIds(uid));
    setDismissedToday(readDismissedReviewsToday(uid));
    setBookmarks(readBookmarks(uid));
    const qSum = getSyncQueueSummary(uid);
    setSyncQueueCount(qSum.count);
    setSyncQueueError(qSum.lastError);
    setHasPendingSync(readPendingSync(uid) || qSum.count > 0);
    setOnboardingOpen(!readOnboardingSeen(uid));
  }, [user?.uid]);

  // Capture ?lesson= or ?module= deep links on first boot so they survive Google Sign-In
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const lessonParam = sp.get('lesson');
      const moduleParam = sp.get('module');
      if (lessonParam || moduleParam) {
        sessionStorage.setItem(
          'mc_pending_deeplink_v1',
          JSON.stringify({ lessonId: lessonParam || undefined, moduleId: moduleParam || undefined })
        );
      }
    } catch {
      // ignore storage/URL errors
    }
  }, []);

  // Defensive guard: a student can NEVER stay on or start on Admin
  useEffect(() => {
    if (authReady && !adminAccess && activeTab === 'admin') {
      setActiveTab('modules');
    }
  }, [authReady, adminAccess, activeTab]);

  // Optional desktop keyboard shortcuts (Alt+1 Cours, Alt+2 Exercices, Alt+3 Polycop, Alt+4 Admin)
  useEffect(() => {
    if (!authReady || !user || activeSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '1') {
        e.preventDefault();
        setActiveTab('modules');
      } else if (e.key === '2') {
        e.preventDefault();
        setActiveTab('qcm');
      } else if (e.key === '3') {
        e.preventDefault();
        setActiveTab('polycops');
      } else if (e.key === '4' && adminAccess) {
        e.preventDefault();
        setActiveTab('admin');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authReady, user, activeSession, adminAccess]);

  // Respectful opted-in local daily reminder check (no push servers)
  useEffect(() => {
    if (!authReady || !user) return;
    maybeFireLocalStudyReminder();
    const id = window.setInterval(() => maybeFireLocalStudyReminder(), 60_000 * 5);
    return () => window.clearInterval(id);
  }, [authReady, user]);

  // Hardware/gesture Back button stack so pressing Back navigates cleanly inside the app
  useBackHandler(activeTab !== 'modules', 'tab_nav', () => {
    tabScrollRef.current[activeTab] = window.scrollY;
    setActiveTab('modules');
    requestAnimationFrame(() => {
      window.scrollTo({ top: tabScrollRef.current.modules || 0, behavior: 'auto' });
    });
  });
  useBackHandler(
    activeTab === 'modules' && courseSubView === 'reader',
    'course_reader_view',
    () => setCourseSubView('modules')
  );
  useBackHandler(Boolean(activeSession), 'quiz_session', () => setActiveSession(null));
  useBackHandler(builderOpen, 'quiz_builder', () => setBuilderOpen(false));
  useBackHandler(settingsOpen, 'settings_sheet', () => setSettingsOpen(false));

  const completedLessonIds = useMemo(
    () => new Set(profile?.completedLessonIds || []),
    [profile?.completedLessonIds]
  );

  // Keep centralized offline availability in sync across NavigationShell, SettingsSheet, and CourseReaderView
  useEffect(() => {
    let active = true;
    const refreshCachedOfflineIds = () => {
      void listCachedPdfLessonIds().then((set) => {
        if (active) setCachedOfflineIds(set);
      });
    };
    refreshCachedOfflineIds();
    window.addEventListener('mc-pdf-cache-updated', refreshCachedOfflineIds);
    return () => {
      active = false;
      window.removeEventListener('mc-pdf-cache-updated', refreshCachedOfflineIds);
    };
  }, [lessons.length]);

  const offlineStats = useMemo(
    () => computeOfflineStats(lessons, cachedOfflineIds),
    [lessons, cachedOfflineIds]
  );

  const orderedModules = useMemo(
    () => (adminAccess ? modules : personalPrefs.applyModuleOrder(modules)),
    [adminAccess, personalPrefs, modules]
  );

  const lessonQuestionCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of questions) {
      if (q.lessonId) {
        map.set(q.lessonId, (map.get(q.lessonId) || 0) + 1);
      }
    }
    return map;
  }, [questions]);

  const lessonQuestionIdsMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const q of questions) {
      if (!q.lessonId) continue;
      const list = map.get(q.lessonId);
      if (list) list.push(q.id);
      else map.set(q.lessonId, [q.id]);
    }
    return map;
  }, [questions]);

  const offlineLessons = useMemo(
    () => lessons.filter((l) => cachedOfflineIds.has(l.id)),
    [lessons, cachedOfflineIds]
  );

  const bookmarkedQuestionIds = useMemo(() => {
    const set = new Set<string>();
    for (const b of bookmarks) {
      if (b.kind === 'question') set.add(b.questionId);
    }
    return set;
  }, [bookmarks]);

  const mistakeCount = useMemo(() => {
    if (questions.length === 0) return Object.keys(mistakes).length;
    const validIds = new Set(questions.map((q) => q.id));
    let count = 0;
    for (const id of Object.keys(mistakes)) {
      if (validIds.has(id)) count += 1;
    }
    return count;
  }, [mistakes, questions]);

  const dailyReviews = useMemo(
    () =>
      computeDailyReviewSuggestions({
        lessons,
        questions,
        attempts,
        mistakes,
        dismissedToday,
      }),
    [lessons, questions, attempts, mistakes, dismissedToday]
  );

  const lastLesson = useMemo(
    () => (lastLessonId ? lessons.find((l) => l.id === lastLessonId) || null : null),
    [lessons, lastLessonId]
  );

  const showToast = useCallback(
    (msg: string, opts?: { undoLabel?: string; onUndo?: () => void }) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ message: msg, undoLabel: opts?.undoLabel, onUndo: opts?.onUndo });
      toastTimerRef.current = window.setTimeout(
        () => {
          setToast(null);
        },
        opts?.onUndo ? 4800 : 3000
      );
    },
    []
  );

  // Sync dark mode class, theme-color, and iOS status bar style cleanly
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', darkMode);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', darkMode ? '#13211B' : '#062E17');
    document
      .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
      ?.setAttribute('content', 'black');
    try {
      localStorage.setItem('mc_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Atomic theme toggle: instant when animations disabled, frame-synced cross-fade when enabled
  const handleToggleDarkMode = useCallback(() => {
    const applyNext = () => {
      setDarkMode((prev) => {
        const next = !prev;
        document.documentElement.classList.toggle('dark', next);
        return next;
      });
    };
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    if (motionEnabled && typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(applyNext);
    } else {
      applyNext();
    }
  }, [motionEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem('mc_ar_tips', showArabicTips ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [showArabicTips]);

  useEffect(() => {
    document.documentElement.classList.toggle('text-large', largeText);
    try {
      localStorage.setItem('mc_text_size', largeText ? 'large' : 'normal');
    } catch {
      // ignore
    }
  }, [largeText]);

  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', !motionEnabled);
    try {
      localStorage.setItem('mc_motion', motionEnabled ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [motionEnabled]);

  // Listen to Firebase Auth state & resolve redirect fallback cleanly
  useEffect(() => {
    void testFirestoreConnection();

    let active = true;
    const redirectPromise = getRedirectResult(auth, browserPopupRedirectResolver)
      .then((res) => {
        if (res?.user && active) {
          setUser(res.user);
        }
      })
      .catch((err) => {
        console.warn('Redirect sign-in error:', err);
        if (active) {
          setAuthError(formatFriendlyAuthError(err));
        }
      });

    const unsub = onAuthStateChanged(auth, (nextUser) => {
      if (!active) return;
      if (nextUser) {
        setUser(nextUser);
        setAuthError(null);
        setAuthReady(true);
      } else {
        void redirectPromise.finally(() => {
          if (!active) return;
          setUser(auth.currentUser);
          setAuthReady(true);
          if (!auth.currentUser) {
            setProfile(null);
            setAttempts([]);
            setActiveSession(null);
            setBuilderOpen(false);
            if (activeTab === 'admin') setActiveTab('modules');
          }
        });
      }
    });

    return () => {
      active = false;
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Offline-First + Version-Gated Incremental Sync:
   * 1. Hydrates instantly from IndexedDB device cache (~15ms, zero spinner).
   * 2. If offline: stops cleanly — app is 100% usable offline!
   * 3. If online (auto boot): checks ONLY `app_config/sync` (1 tiny read!).
   *    - Skips downloading 1636+ questions when cached version matches!
   *    - Downloads only new/updated data when version changed or metadata expired.
   * 4. On manual sync (refresh button): force-downloads fresh data & updates device cache.
   */
  const loadStudyData = useCallback(
    async (currentUser: User, isManualSync = false) => {
      if (isManualSync) {
        if (!navigator.onLine) {
          showToast('Connectez-vous à Internet, puis touchez Synchroniser.');
          return;
        }
        setSyncing(true);
      }
      setLoadErrors([]);

      try {
        // Step 1: Instant hydration from IndexedDB on initial boot
        let cached = null;
        if (!isManualSync) {
          const [cachedBundle, cachedProf, cachedAtts] = await Promise.all([
            readCachedStudyBundle(),
            readCachedProfile(currentUser.uid),
            readCachedAttempts(currentUser.uid),
          ]);
          cached = cachedBundle;

          if (cachedBundle && cachedBundle.modules.length > 0) {
            setModules(cachedBundle.modules);
            setLessons(cachedBundle.lessons);
            setQuizzes(cachedBundle.quizzes);
            setExams(cachedBundle.exams);
            setQuestions(cachedBundle.questions);
            setSyncConfig(cachedBundle.syncConfig);
            setDataLoading(false);
            setHasHydrated(true);
          } else {
            setDataLoading(true);
          }

          if (cachedProf) setProfile(cachedProf);
          if (cachedAtts.length > 0) setAttempts(cachedAtts);

          // Offline OR quota backoff active? Serve smoothly from device cache!
          if (!navigator.onLine || (cachedBundle && cachedBundle.modules.length > 0 && isQuotaBackoffActive())) {
            setDataLoading(false);
            setHasHydrated(true);
            return;
          }
        }

        // Step 2: Smart version-gated sync (avoid re-downloading 1636+ questions every open)
        const now = Date.now();
        if (!isManualSync && cached && cached.modules.length > 0 && cached.lessons.length > 0) {
          const remoteSync = await fetchSyncConfig();
          const remoteVersion =
            typeof remoteSync?.questionsVersion === 'number' ? remoteSync.questionsVersion : null;
          const cachedVersion = cached.questionsVersion;

          const remoteMetaVersion =
            typeof remoteSync?.metadataVersion === 'number' ? remoteSync.metadataVersion : null;
          const cachedMetaVersion =
            typeof cached.metadataVersion === 'number' ? cached.metadataVersion : null;

          const versionChanged =
            remoteVersion !== null && (cachedVersion === null || remoteVersion > cachedVersion);
          const metadataVersionChanged =
            remoteMetaVersion !== null &&
            (cachedMetaVersion === null || remoteMetaVersion > cachedMetaVersion);
          const questionsEmpty = cached.questions.length === 0;
          const metadataStale = now - cached.metadataSavedAt > METADATA_TTL_MS;
          const fallbackStale =
            remoteVersion === null && now - cached.savedAt > FALLBACK_FULL_TTL_MS;

          if (!versionChanged && !metadataVersionChanged && !questionsEmpty && !metadataStale && !fallbackStale) {
            // Device cache is completely fresh — refresh only user profile/attempts silently
            const [profileRes, attemptsRes, countRes] = await Promise.allSettled([
              ensureUserProfile(currentUser),
              fetchUserAttempts(currentUser.uid),
              isAdminUser(currentUser) ? fetchStudentCount() : Promise.resolve(null),
            ]);
            if (profileRes.status === 'fulfilled') {
              setProfile(profileRes.value);
              void writeCachedProfile(profileRes.value);
            }
            if (attemptsRes.status === 'fulfilled') {
              setAttempts(attemptsRes.value);
              void writeCachedAttempts(currentUser.uid, attemptsRes.value);
            }
            if (countRes.status === 'fulfilled') setStudentCount(countRes.value);
            if (
              navigator.onLine &&
              remoteSync &&
              profileRes.status === 'fulfilled' &&
              attemptsRes.status === 'fulfilled'
            ) {
              saveLastSyncTimestamp(now);
              setLastSyncAt(now);
              if (getSyncQueueSummary(currentUser.uid).count === 0) {
                setPendingSync(currentUser.uid, false);
                setHasPendingSync(false);
              }
            }
            return;
          }

          // Only metadata changed/expired (questions still up to date) -> fast small download!
          if (!versionChanged && !questionsEmpty && (metadataVersionChanged || metadataStale || fallbackStale)) {
            const meta = await fetchMetadataOnly();
            if (meta.errors.length === 0 && meta.modules.length > 0) {
              setModules(meta.modules);
              setLessons(meta.lessons);
              setQuizzes(meta.quizzes);
              setExams(meta.exams);
              await writeCachedStudyBundle({
                ...cached,
                modules: meta.modules,
                lessons: meta.lessons,
                quizzes: meta.quizzes,
                exams: meta.exams,
                syncConfig: remoteSync || cached.syncConfig,
                metadataVersion: remoteMetaVersion ?? cachedMetaVersion ?? null,
                metadataSavedAt: now,
              });
            }
            const [profileRes, attemptsRes, countRes] = await Promise.allSettled([
              ensureUserProfile(currentUser),
              fetchUserAttempts(currentUser.uid),
              isAdminUser(currentUser) ? fetchStudentCount() : Promise.resolve(null),
            ]);
            if (profileRes.status === 'fulfilled') {
              setProfile(profileRes.value);
              void writeCachedProfile(profileRes.value);
            }
            if (attemptsRes.status === 'fulfilled') {
              setAttempts(attemptsRes.value);
              void writeCachedAttempts(currentUser.uid, attemptsRes.value);
            }
            if (countRes.status === 'fulfilled') setStudentCount(countRes.value);
            if (
              navigator.onLine &&
              meta.errors.length === 0 &&
              meta.modules.length > 0
            ) {
              saveLastSyncTimestamp(now);
              setLastSyncAt(now);
              if (
                profileRes.status === 'fulfilled' &&
                attemptsRes.status === 'fulfilled' &&
                getSyncQueueSummary(currentUser.uid).count === 0
              ) {
                setPendingSync(currentUser.uid, false);
                setHasPendingSync(false);
              }
            }
            return;
          }

          // Version changed -> download ONLY fresh questions + metadata quietly!
          if (versionChanged && !questionsEmpty) {
            const [meta, qRes] = await Promise.all([fetchMetadataOnly(), fetchQuestionsBank()]);
            const errs = [...meta.errors, qRes.error].filter((e): e is string => Boolean(e));
            if (errs.length > 0) setLoadErrors(errs);

            const nextModules = meta.modules.length > 0 ? meta.modules : cached.modules;
            const nextLessons = meta.lessons.length > 0 ? meta.lessons : cached.lessons;
            const nextQuizzes = meta.quizzes.length > 0 || !meta.errors.includes('quizzes') ? meta.quizzes : cached.quizzes;
            const nextExams = meta.exams.length > 0 || !meta.errors.includes('exams') ? meta.exams : cached.exams;
            const nextQuestions = qRes.error ? cached.questions : qRes.questions;

            setModules(nextModules);
            setLessons(nextLessons);
            setQuizzes(nextQuizzes);
            setExams(nextExams);
            setQuestions(nextQuestions);
            setSyncConfig(remoteSync);

            await writeCachedStudyBundle({
              modules: nextModules,
              lessons: nextLessons,
              quizzes: nextQuizzes,
              exams: nextExams,
              questions: nextQuestions,
              syncConfig: remoteSync,
              questionsVersion: remoteVersion,
              metadataVersion: remoteMetaVersion ?? cachedMetaVersion ?? null,
              metadataSavedAt: now,
              savedAt: now,
            });
            if (navigator.onLine && errs.length === 0) {
              saveLastSyncTimestamp(now);
              setLastSyncAt(now);
            }
            showToast('Nouveautés téléchargées et enregistrées hors ligne.');
            return;
          }
        }

        // Step 3: Full fetch (first launch with empty cache OR manual sync button)
        const publicData = await fetchAllPublicData();
        setModules(publicData.modules);
        setLessons(publicData.lessons);
        setQuizzes(publicData.quizzes);
        setExams(publicData.exams);
        setQuestions(publicData.questions);
        setSyncConfig(publicData.syncConfig);

        if (publicData.errors.length > 0) {
          setLoadErrors(publicData.errors);
          if (publicData.errors.some((e) => /quota|resource-exhausted/i.test(e))) {
            setQuotaBackoff(15);
          }
        } else {
          clearQuotaBackoff();
          saveLastSyncTimestamp(now);
          setLastSyncAt(now);
          await writeCachedStudyBundle({
            modules: publicData.modules,
            lessons: publicData.lessons,
            quizzes: publicData.quizzes,
            exams: publicData.exams,
            questions: publicData.questions,
            syncConfig: publicData.syncConfig,
            questionsVersion:
              typeof publicData.syncConfig?.questionsVersion === 'number'
                ? publicData.syncConfig.questionsVersion
                : null,
            metadataVersion:
              typeof publicData.syncConfig?.metadataVersion === 'number'
                ? publicData.syncConfig.metadataVersion
                : null,
            metadataSavedAt: now,
            savedAt: now,
          });
        }

        // Load profile, attempts & admin student count independently
        const [profileRes, attemptsRes, countRes] = await Promise.allSettled([
          ensureUserProfile(currentUser),
          fetchUserAttempts(currentUser.uid),
          isAdminUser(currentUser) ? fetchStudentCount() : Promise.resolve(null),
        ]);

        if (profileRes.status === 'fulfilled') {
          setProfile(profileRes.value);
          void writeCachedProfile(profileRes.value);
        }
        if (attemptsRes.status === 'fulfilled') {
          setAttempts(attemptsRes.value);
          void writeCachedAttempts(currentUser.uid, attemptsRes.value);
        }
        if (countRes.status === 'fulfilled') setStudentCount(countRes.value);

        if (
          publicData.errors.length === 0 &&
          profileRes.status === 'fulfilled' &&
          attemptsRes.status === 'fulfilled' &&
          getSyncQueueSummary(currentUser.uid).count === 0
        ) {
          setPendingSync(currentUser.uid, false);
          setHasPendingSync(false);
        }

        if (isManualSync) {
          if (publicData.errors.length === 0) {
            setSyncConfirmed(true);
            if (syncConfirmedTimerRef.current) window.clearTimeout(syncConfirmedTimerRef.current);
            syncConfirmedTimerRef.current = window.setTimeout(() => {
              setSyncConfirmed(false);
            }, 2200);
          } else {
            showToast('Synchronisation partielle — certaines données n’ont pas pu être actualisées.');
          }
        }
      } catch (err) {
        if (isManualSync) {
          showToast(formatFriendlyFirestoreError(err));
        }
      } finally {
        setDataLoading(false);
        setHasHydrated(true);
        setSyncing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!authReady || !user) return;
    void loadStudyData(user, false);
  }, [authReady, user, loadStudyData]);

  // Background fetch of peer-shared quizzes (never blocks offline hydration)
  useEffect(() => {
    if (!authReady || !user || !isOnline) return;
    let cancelled = false;
    fetchSharedQuizzes()
      .then((rows) => {
        if (!cancelled) setSharedQuizzes(rows);
      })
      .catch(() => {
        // Silent offline fallback: local cache stays intact
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, isOnline]);

  const wrongQuestionIds = useMemo(() => new Set(Object.keys(mistakes)), [mistakes]);

  const handleSharedQuizCreated = useCallback((record: SharedQuizRecord) => {
    setSharedQuizzes((prev) => [record, ...prev.filter((item) => item.id !== record.id)]);
    void createSharedQuiz(record).catch(() => {
      // Kept optimistically in local cache
    });
  }, []);

  const handleDeleteSharedQuiz = useCallback((quizId: string) => {
    setSharedQuizzes((prev) => prev.filter((item) => item.id !== quizId));
    void deleteSharedQuiz(quizId).catch(() => {
      // Already removed locally; server rules guard actual deletion
    });
  }, []);

  // Flush queued offline mutations automatically on reconnect / startup (exponential backoff)
  const runQueueFlush = useCallback(
    async (uid: string, force = false) => {
      const res = await flushSyncQueue(uid, { force });
      setSyncQueueCount(res.remaining);
      setSyncQueueError(res.lastError);
      if (res.remaining === 0) {
        setPendingSync(uid, false);
        setHasPendingSync(false);
      } else {
        setHasPendingSync(true);
      }
      if (res.flushed > 0) {
        showToast(`${res.flushed} modification(s) synchronisée(s).`);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    if (isOnline) {
      void runQueueFlush(uid, false);
    }
    const onOnline = () => {
      void runQueueFlush(uid, true);
    };
    window.addEventListener('online', onOnline);
    const interval = window.setInterval(() => {
      if (navigator.onLine && getSyncQueueSummary(uid).count > 0) {
        void runQueueFlush(uid, false);
      }
    }, 30_000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(interval);
    };
  }, [authReady, user, isOnline, runQueueFlush]);

  // Non-blocking check for remote update announcement (`app_config/update`) & waiting SW
  useEffect(() => {
    if (!authReady || !user || !isOnline) return;
    let active = true;
    void fetchAppUpdateConfig().then((cfg) => {
      if (!active) return;
      const dismissed = readDismissedUpdateCode();
      if (cfg.enabled && cfg.versionCode > APP_VERSION_CODE && cfg.versionCode > dismissed) {
        setUpdateNotice(cfg);
      } else {
        setUpdateNotice(null);
      }
    });
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.getRegistration().then((reg) => {
        if (!active || !reg) return;
        if (reg.waiting) setSwUpdateReady(true);
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              setSwUpdateReady(true);
            }
          });
        });
      });
    }
    return () => {
      active = false;
    };
  }, [authReady, user, isOnline]);

  // Autonomous AI QCU runner (Admin only — always saved as draft first)
  const triggerAiBatch = useCallback(
    async (trigger: AiTriggerKind, targetLessonId?: string) => {
      if (!user || !adminAccess || aiRunningRef.current || lessons.length === 0) return;
      aiRunningRef.current = true;
      setAiRunning(true);
      try {
        const finalState = await runAiQcuBatch({
          trigger,
          user,
          modules,
          lessons,
          questions,
          targetLessonId,
          prevState: aiStateRef.current,
          onStateChange: (next) => {
            aiStateRef.current = next;
            setAiState(next);
          },
          onBatchSaved: async (savedCount) => {
            await loadStudyData(user, true);
            showToast(`+${savedCount} QCU générés en attente dans l’onglet IA.`);
          },
        });
        if (trigger === 'manual' && finalState.lastStatus !== 'ready') {
          showToast(finalState.lastMessage);
        } else if (
          trigger === 'manual' &&
          finalState.lastStatus === 'ready' &&
          finalState.history[0]?.savedCount === 0
        ) {
          showToast(finalState.lastMessage);
        }
      } finally {
        aiRunningRef.current = false;
        setAiRunning(false);
      }
    },
    [user, adminAccess, modules, lessons, questions, loadStudyData, showToast]
  );

  const triggerAiBatchRef = useRef(triggerAiBatch);
  triggerAiBatchRef.current = triggerAiBatch;

  // Active study time & device telemetry (only runs while visible; flushes every 60s & on hide)
  const studySecondsRef = useRef<number>(0);
  const lastFlushedSecRef = useRef<number>(0);
  const attemptsCountRef = useRef<number>(0);
  const profileDevicesRef = useRef<string[]>([]);

  useEffect(() => {
    attemptsCountRef.current = attempts.length;
  }, [attempts.length]);

  useEffect(() => {
    if (!profile) return;
    profileDevicesRef.current = profile.devices || [];
    const localSec = user ? readLocalStudySeconds(user.uid) : 0;
    const remoteSec = profile.totalTimeSec || 0;
    const bestSec = Math.max(localSec, remoteSec, studySecondsRef.current);
    studySecondsRef.current = bestSec;
    if (user && bestSec > localSec) {
      writeLocalStudySeconds(user.uid, bestSec);
    }
  }, [profile, user]);

  useEffect(() => {
    if (!authReady || !user) return;
    const currentDevice = detectReadableDeviceLabel();
    const uid = user.uid;
    studySecondsRef.current = Math.max(
      studySecondsRef.current,
      readLocalStudySeconds(uid),
      profile?.totalTimeSec || 0
    );

    const flushTelemetry = () => {
      if (!navigator.onLine) return;
      const totalSec = studySecondsRef.current;
      // Avoid redundant writes if nothing meaningfully changed after initial handshake
      if (lastFlushedSecRef.current > 0 && totalSec - lastFlushedSecRef.current < 15) return;
      lastFlushedSecRef.current = totalSec;
      void syncUserActivityTelemetry({
        uid,
        currentDevice,
        knownDevices: profileDevicesRef.current,
        totalTimeSec: totalSec,
        quizCount: attemptsCountRef.current,
      });
    };

    // Initial handshake ~4s after load so we record active device & session visit
    const initTimer = window.setTimeout(() => {
      if (navigator.onLine) {
        lastFlushedSecRef.current = studySecondsRef.current;
        void syncUserActivityTelemetry({
          uid,
          currentDevice,
          knownDevices: profileDevicesRef.current,
          totalTimeSec: studySecondsRef.current,
          quizCount: attemptsCountRef.current,
        });
      }
    }, 4000);

    // Count visible active seconds cleanly in memory + localStorage every 15s, Firestore every 60s
    let visibleTicks = 0;
    const secInterval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      studySecondsRef.current += 1;
      visibleTicks += 1;
      if (visibleTicks % 15 === 0) {
        writeLocalStudySeconds(uid, studySecondsRef.current);
      }
      if (visibleTicks % 60 === 0) {
        flushTelemetry();
      }
    }, 1000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        writeLocalStudySeconds(uid, studySecondsRef.current);
        flushTelemetry();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(secInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
      writeLocalStudySeconds(uid, studySecondsRef.current);
    };
  }, [authReady, user]);

  const handleToggleAiSetting = useCallback((key: 'nightlyEnabled' | 'appOpenEnabled' | 'all') => {
    let turnedOn = false;
    setAiState((prev) => {
      const nextBool =
        key === 'all' ? !(prev.nightlyEnabled || prev.appOpenEnabled) : !prev[key];
      turnedOn = nextBool;
      const next: AiGeneratorState =
        key === 'all'
          ? {
              ...prev,
              nightlyEnabled: nextBool,
              appOpenEnabled: nextBool,
              lastStatus: nextBool && prev.lastStatus === 'pause' ? 'ready' : prev.lastStatus,
            }
          : { ...prev, [key]: nextBool };
      aiStateRef.current = next;
      writeAiGeneratorState(next);
      return next;
    });
    if (turnedOn && navigator.onLine && !aiRunningRef.current) {
      window.setTimeout(() => {
        if (navigator.onLine && !aiRunningRef.current && shouldRunAppOpenTrigger(aiStateRef.current)) {
          void triggerAiBatchRef.current('open');
        }
      }, 600);
    }
  }, []);

  // Trigger 1: App-Open check (Admin only, online-first, 10m cooldown / 1h after 429)
  useEffect(() => {
    if (!authReady || !user || !adminAccess || lessons.length === 0) return;
    if (appOpenCheckedRef.current) return;
    if (!navigator.onLine) return; // Never consume check while offline

    const timer = window.setTimeout(() => {
      appOpenCheckedRef.current = true;
      if (!navigator.onLine || aiRunningRef.current) return;
      if (shouldRunAppOpenTrigger(aiStateRef.current)) {
        void triggerAiBatchRef.current('open');
      }
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [authReady, user, adminAccess, lessons.length, isOnline]);

  // Trigger 2: Online auto-run (every 15 min when enabled & online, always saved as draft)
  useEffect(() => {
    if (!authReady || !user || !adminAccess || lessons.length === 0) return;
    const interval = window.setInterval(() => {
      if (!navigator.onLine || aiRunningRef.current) return;
      if (shouldRunNightlyTrigger(aiStateRef.current)) {
        void triggerAiBatchRef.current('nightly');
      }
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [authReady, user, adminAccess, lessons.length]);

  // Google Sign-In (signInWithPopup with explicit resolver + signInWithRedirect fallback)
  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
      if (cred.user) {
        setUser(cred.user);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
          return;
        } catch (redirectErr) {
          setAuthError(formatFriendlyAuthError(redirectErr));
        }
      } else {
        setAuthError(formatFriendlyAuthError(err));
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const [deletingAccount, setDeletingAccount] = useState(false);

  const handleSignOut = async () => {
    // Keep studentState local study progress; clear only remote profile/attempts cache
    if (user) {
      void clearUserCache(user.uid);
    }
    await signOut(auth);
    setActiveTab('modules');
    setActiveSession(null);
    setBuilderOpen(false);
  };

  const handleExportMyData = useCallback(() => {
    if (!user) return;
    try {
      const payload = {
        app: 'Fermli',
        exportedAt: new Date().toISOString(),
        profile: profile
          ? {
              userId: profile.userId,
              displayName: profile.displayName,
              email: profile.email,
              track: profile.track,
              completedLessonIds: profile.completedLessonIds,
            }
          : null,
        attempts: attempts.map((a) => ({
          id: a.id,
          quizId: a.quizId,
          title: a.title,
          moduleId: a.moduleId || null,
          lessonId: a.lessonId || null,
          score: a.score,
          total: a.total,
          source: a.source,
          createdAt: a.createdAt || null,
        })),
        bookmarks,
        mistakes,
        lessonPages,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mon-cahier-mes-donnees-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast('Export JSON téléchargé.');
    } catch {
      showToast('Impossible d’exporter vos données pour le moment.');
    }
  }, [user, profile, attempts, bookmarks, mistakes, lessonPages, showToast]);

  const handleDeleteAccount = useCallback(async () => {
    if (!user || deletingAccount) return;
    if (!navigator.onLine) {
      showToast('Connexion Internet requise pour supprimer votre compte.');
      return;
    }
    setDeletingAccount(true);
    try {
      const targetUid = user.uid;
      // Ensure fresh Google session BEFORE deleting Firestore data so requires-recent-login
      // never leaves the user with wiped remote data and an active account.
      const lastSignInMs = user.metadata.lastSignInTime
        ? Date.parse(user.metadata.lastSignInTime)
        : 0;
      const isFresh = lastSignInMs > 0 && Date.now() - lastSignInMs < 4 * 60 * 1000;
      if (!isFresh) {
        try {
          await reauthenticateWithPopup(user, googleProvider, browserPopupRedirectResolver);
        } catch (reauthErr: unknown) {
          const code = (reauthErr as { code?: string })?.code || '';
          if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
            showToast('Suppression annulée. Vos données sont intactes.');
            return;
          }
          showToast(
            'Sécurité Google : reconnectez-vous puis relancez la suppression. Vos données ont été conservées.'
          );
          return;
        }
      }

      await deleteStudentFirestoreData(targetUid);
      try {
        await deleteUser(user);
      } catch (authErr: unknown) {
        const code = (authErr as { code?: string })?.code || '';
        if (code === 'auth/requires-recent-login') {
          showToast(
            'Sécurité Google : reconnectez-vous puis relancez la suppression. Vos données locales ont été conservées.'
          );
          return;
        }
        throw authErr;
      }
      // Clear local cache/state ONLY after remote account deletion succeeds
      void clearUserCache(targetUid);
      clearSyncQueue(targetUid);
      clearAllStudentLocalState(targetUid);
      setSharedQuizProgress({});
      setSettingsOpen(false);
      setActiveTab('modules');
      setActiveSession(null);
      setBuilderOpen(false);
      showToast('Votre compte et vos données ont été supprimés.');
    } catch (err) {
      showToast(formatFriendlyFirestoreError(err));
    } finally {
      setDeletingAccount(false);
    }
  }, [user, deletingAccount, showToast]);

  const handleOpenModule = useCallback(
    (moduleId: string) => {
      tabScrollRef.current[activeTab] = window.scrollY;
      setCourseModuleId(moduleId);
      setPendingLessonId(null);
      setOpenReaderOnJump(false);
      setCourseSubView('reader');
      setActiveTab('modules');
      tabScrollRef.current.modules = 0;
      if (user) {
        const mod = modules.find((m) => m.id === moduleId);
        if (mod) {
          setRecentItems(
            pushRecentItem(user.uid, {
              kind: 'module',
              id: mod.id,
              title: mod.title,
              subtitle: mod.code || undefined,
            })
          );
        }
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [activeTab, modules, user]
  );

  const handleOpenLessonDirect = useCallback(
    (lesson: Lesson) => {
      tabScrollRef.current[activeTab] = window.scrollY;
      setCourseModuleId(lesson.moduleId || 'all');
      setPendingLessonId(lesson.id);
      setOpenReaderOnJump(true);
      setLastLessonId(lesson.id);
      saveLastLessonId(lesson.id);
      setCourseSubView('reader');
      setActiveTab('modules');
      tabScrollRef.current.modules = 0;
      if (user) {
        setRecentItems(
          pushRecentItem(user.uid, {
            kind: 'lesson',
            id: lesson.id,
            title: lesson.title,
            subtitle: lesson.moduleTitle || undefined,
          })
        );
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [activeTab, user]
  );

  const handleLessonOpened = useCallback(
    (lessonId: string) => {
      setLastLessonId(lessonId);
      saveLastLessonId(lessonId);
      if (user) {
        const target = lessons.find((l) => l.id === lessonId);
        if (target) {
          setRecentItems(
            pushRecentItem(user.uid, {
              kind: 'lesson',
              id: target.id,
              title: target.title,
              subtitle: target.moduleTitle || undefined,
            })
          );
        }
      }
    },
    [lessons, user]
  );

  const handleStartSession = useCallback(
    (
      session: ActiveQuizSession,
      seed?: {
        answers: Record<string, number[]>;
        idkIds: string[];
        submitted?: boolean;
        questionId?: string;
      }
    ) => {
      setQuizReturnContext(null);
      if (user) {
        const nextSeen = markQuestionsSeen(
          user.uid,
          session.questions.map((q) => q.id)
        );
        setSeenCounts(nextSeen);
        if (session.source === 'bank' || session.source === 'exam' || session.lessonId) {
          setRecentItems(
            pushRecentItem(user.uid, {
              kind: 'quiz',
              id: session.id,
              title: session.title,
              subtitle: session.subtitle || `${session.questions.length} questions`,
            })
          );
        }
      }
      setActiveDraftSeed(seed || null);
      setActiveSession(session);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [user]
  );

  // Consume deep-link (?lesson= / ?module=) once authenticated and content is loaded
  useEffect(() => {
    if (!authReady || !user || modules.length === 0 || lessons.length === 0) return;
    try {
      const raw = sessionStorage.getItem('mc_pending_deeplink_v1');
      if (!raw) return;
      sessionStorage.removeItem('mc_pending_deeplink_v1');
      const parsed = JSON.parse(raw) as { lessonId?: string; moduleId?: string };
      if (parsed.lessonId) {
        const target = lessons.find((l) => l.id === parsed.lessonId);
        if (target) handleOpenLessonDirect(target);
      } else if (parsed.moduleId) {
        const mod = modules.find((m) => m.id === parsed.moduleId);
        if (mod) handleOpenModule(mod.id);
      }
      const cleanUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    } catch {
      // ignore invalid deep-link state
    }
  }, [authReady, user, modules, lessons, handleOpenLessonDirect, handleOpenModule]);

  const handleResumeDraft = useCallback(() => {
    if (!activeQuizDraft) return;
    handleStartSession(activeQuizDraft.session, {
      answers: activeQuizDraft.answers,
      idkIds: activeQuizDraft.idkIds,
    });
  }, [activeQuizDraft, handleStartSession]);

  const handleAbandonDraft = useCallback(() => {
    if (!user) return;
    clearActiveQuizDraft(user.uid);
    setActiveQuizDraft(null);
    setActiveDraftSeed(null);
    showToast('Série en cours abandonnée.');
  }, [showToast, user]);

  const handleReviewMistakes = useCallback(() => {
    const validMistakeQs = questions.filter((q) => Boolean(mistakes[q.id]));
    if (validMistakeQs.length === 0) {
      showToast('Aucune erreur à revoir pour le moment — bravo !');
      return;
    }
    const ordered = prioritizeQuestions(validMistakeQs, seenCounts, Math.min(30, validMistakeQs.length));
    handleStartSession({
      id: `mistakes_${Date.now()}`,
      title: 'Révision de mes erreurs',
      subtitle: `${ordered.length} question${ordered.length > 1 ? 's' : ''} à revoir`,
      source: 'bank',
      isMockExam: false,
      isMistakeReview: true,
      questions: ordered,
      startedAtMs: Date.now(),
    });
  }, [handleStartSession, mistakes, questions, seenCounts, showToast]);

  const handleQuickReview = useCallback(() => {
    const mistakeQs = questions.filter((q) => Boolean(mistakes[q.id]));
    const priorityLessonIds = new Set(dailyReviews.map((d) => d.lesson.id));
    const priorityLessonQs = questions.filter(
      (q) => q.lessonId && priorityLessonIds.has(q.lessonId) && !mistakes[q.id]
    );

    const picked: Question[] = [];
    const usedIds = new Set<string>();
    const pushUnique = (list: Question[], limit: number) => {
      for (const q of list) {
        if (picked.length >= limit) break;
        if (!usedIds.has(q.id)) {
          usedIds.add(q.id);
          picked.push(q);
        }
      }
    };

    if (mistakeQs.length > 0 || priorityLessonQs.length > 0) {
      pushUnique(prioritizeQuestions(mistakeQs, seenCounts, 12), 12);
      pushUnique(prioritizeQuestions(priorityLessonQs, seenCounts, 20), 20);
      if (picked.length < 20) {
        const remaining = questions.filter((q) => !usedIds.has(q.id));
        pushUnique(prioritizeQuestions(remaining, seenCounts, 20 - picked.length), 20);
      }
      if (picked.length === 0) {
        showToast('Aucune question disponible pour le moment.');
        return;
      }
      handleStartSession({
        id: `quick_${Date.now()}`,
        title: 'Révision rapide',
        subtitle: `${picked.length} questions ciblées`,
        source: 'bank',
        isMockExam: false,
        isMistakeReview: mistakeQs.length > 0 && picked.every((q) => Boolean(mistakes[q.id])),
        questions: picked,
        startedAtMs: Date.now(),
      });
      return;
    }

    // Brand-new student with no mistakes or history yet -> start on first lesson with questions
    const firstLessonWithQs = lessons.find((l) => (lessonQuestionCounts.get(l.id) || 0) > 0);
    if (firstLessonWithQs) {
      const pool = questions.filter((q) => q.lessonId === firstLessonWithQs.id);
      const selected = prioritizeQuestions(pool, seenCounts, Math.min(20, pool.length));
      showToast(`Première révision sur « ${firstLessonWithQs.title} ».`);
      handleStartSession({
        id: `quick_first_${firstLessonWithQs.id}_${Date.now()}`,
        title: firstLessonWithQs.title,
        subtitle: firstLessonWithQs.moduleTitle,
        moduleId: firstLessonWithQs.moduleId,
        lessonId: firstLessonWithQs.id,
        source: 'bank',
        isMockExam: false,
        questions: selected,
        startedAtMs: Date.now(),
      });
      return;
    }

    if (questions.length > 0) {
      showToast('Première série sélectionnée pour démarrer.');
      const selected = prioritizeQuestions(questions, seenCounts, Math.min(20, questions.length));
      handleStartSession({
        id: `quick_start_${Date.now()}`,
        title: 'Première révision',
        subtitle: `${selected.length} questions`,
        source: 'bank',
        isMockExam: false,
        questions: selected,
        startedAtMs: Date.now(),
      });
    } else {
      showToast('Aucune question disponible pour le moment.');
    }
  }, [dailyReviews, handleStartSession, lessonQuestionCounts, lessons, mistakes, questions, seenCounts, showToast]);

  const handleTogglePinModule = useCallback(
    (moduleId: string) => {
      if (!user) return;
      const next = togglePinnedModuleId(user.uid, moduleId);
      setPinnedModuleIds(next);
      showToast(next.includes(moduleId) ? 'Module épinglé en haut.' : 'Épingle retirée.');
    },
    [showToast, user]
  );

  const handleDismissReview = useCallback(
    (lessonId: string) => {
      if (!user) return;
      setDismissedToday(dismissReviewToday(user.uid, lessonId));
      showToast('Masqué pour aujourd’hui.');
    },
    [showToast, user]
  );

  const handleToggleDarijaLabels = useCallback(() => {
    setDarijaLabels((prev) => {
      const next = !prev;
      saveDarijaLabelsEnabled(next);
      return next;
    });
  }, []);

  const handleLessonPageChange = useCallback(
    (lessonId: string, page: number, numPages: number, lastTab?: 'pdf' | 'summary') => {
      if (!user) return;
      setLessonPages((prev) => {
        const cur = prev[lessonId];
        if (
          cur &&
          cur.page === page &&
          cur.numPages === numPages &&
          (!lastTab || cur.lastTab === lastTab) &&
          cur.pagesViewed?.includes(page)
        ) {
          return prev;
        }
        return saveLessonPageProgress(user.uid, lessonId, page, numPages, lastTab);
      });
    },
    [user]
  );

  const handleReaderPrefsChange = useCallback(
    (nextPrefs: ReaderPrefs) => {
      setReaderPrefs(nextPrefs);
      if (user) {
        saveReaderPrefs(user.uid, nextPrefs);
      }
    },
    [user]
  );

  const isPageBookmarked = useCallback(
    (lessonId: string, page: number) =>
      bookmarks.some((b) => b.kind === 'page' && b.lessonId === lessonId && b.page === page),
    [bookmarks]
  );

  const handleTogglePageBookmark = useCallback(
    (lesson: Lesson, page: number) => {
      if (!user) return;
      const { list, added } = togglePageBookmark(user.uid, {
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        moduleId: lesson.moduleId,
        moduleTitle: lesson.moduleTitle,
        page,
      });
      setBookmarks(list);
      showToast(added ? `Page ${page} ajoutée aux favoris.` : `Page ${page} retirée des favoris.`);
    },
    [showToast, user]
  );

  const handleToggleQuestionBookmark = useCallback(
    (q: Question) => {
      if (!user) return;
      const { list, added } = toggleQuestionBookmark(user.uid, {
        questionId: q.id,
        prompt: q.prompt,
        lessonId: q.lessonId,
        lessonTitle: q.lessonTitle,
        moduleId: q.moduleId,
        moduleTitle: q.moduleTitle,
      });
      setBookmarks(list);
      showToast(added ? 'Question ajoutée aux favoris.' : 'Question retirée des favoris.');
    },
    [showToast, user]
  );

  const handleRemoveBookmark = useCallback(
    (bookmarkId: string) => {
      if (!user) return;
      setBookmarks(removeBookmarkById(user.uid, bookmarkId));
      showToast('Favori retiré.');
    },
    [showToast, user]
  );

  const handleOpenBookmarkedPage = useCallback(
    (lessonId: string, page: number) => {
      const target = lessons.find((l) => l.id === lessonId);
      if (!target || !user) return;
      const curNumPages = lessonPages[lessonId]?.numPages || target.pageCount || page;
      setLessonPages(saveLessonPageProgress(user.uid, lessonId, page, Math.max(curNumPages, page)));
      setSettingsOpen(false);
      handleOpenLessonDirect(target);
    },
    [handleOpenLessonDirect, lessonPages, lessons, user]
  );

  const handleCancelModuleDownload = useCallback(() => {
    moduleDownloadAbortRef.current?.abort();
  }, []);

  const handleDownloadModuleOffline = useCallback(
    async (moduleId: string) => {
      const mod = modules.find((m) => m.id === moduleId);
      if (!mod) return;
      const targets = lessons.filter(
        (l) => lessonMatchesModule(l, mod) && lessonHasPdfSource(l) && !cachedOfflineIds.has(l.id)
      );
      if (targets.length === 0) {
        showToast('Tous les PDF de ce module sont déjà hors ligne.');
        return;
      }
      if (!navigator.onLine) {
        showToast('Connectez-vous à Internet pour télécharger ce module.');
        return;
      }

      moduleDownloadAbortRef.current?.abort();
      const controller = new AbortController();
      moduleDownloadAbortRef.current = controller;

      let done = 0;
      let failed = 0;
      setModuleDownloadState({ moduleId, done: 0, total: targets.length, failed: 0, running: true });

      for (const lesson of targets) {
        if (controller.signal.aborted) break;
        const res = await cacheLessonForOffline(lesson);
        if (controller.signal.aborted) break;
        if (res.ok) done += 1;
        else failed += 1;
        setModuleDownloadState({ moduleId, done, total: targets.length, failed, running: true });
      }

      const wasAborted = controller.signal.aborted;
      setModuleDownloadState({
        moduleId,
        done,
        total: targets.length,
        failed,
        running: false,
      });
      if (wasAborted) {
        showToast(`Téléchargement annulé (${done}/${targets.length}).`);
      } else if (failed === 0) {
        showToast(`${done} cours enregistrés hors ligne.`);
      } else {
        showToast(`${done}/${targets.length} téléchargés · ${failed} échec(s).`);
      }
    },
    [cachedOfflineIds, lessons, modules, showToast]
  );

  const openQuizBuilder = useCallback((opts?: { moduleId?: string; lessonId?: string }) => {
    setBuilderModuleId(opts?.moduleId);
    setBuilderLessonId(opts?.lessonId);
    setBuilderOpen(true);
  }, []);

  const handleQuickPracticeLesson = useCallback(
    (lesson: Lesson) => {
      const uid = user?.uid || 'anon';
      const prefs = readExercisePrefs(uid);
      const validLessonQs = questions.filter(
        (q) => q.lessonId === lesson.id && q.options.length >= 2 && q.correctIndices.length >= 1
      );
      if (validLessonQs.length === 0) {
        openQuizBuilder({ moduleId: lesson.moduleId, lessonId: lesson.id });
        return;
      }
      const formatPool =
        prefs.format !== 'Mixte'
          ? validLessonQs.filter((q) => q.questionType === prefs.format)
          : validLessonQs;
      const pool = formatPool.length > 0 ? formatPool : validLessonQs;
      const formatUsed = formatPool.length > 0 ? prefs.format : 'Mixte';
      const targetCount = Math.min(Math.max(1, prefs.count), pool.length);
      const selected = prioritizeQuestions(pool, seenCounts, targetCount);
      handleStartSession({
        id: `quick_lesson_${lesson.id}_${Date.now()}`,
        title: lesson.title,
        subtitle: `${formatUsed} · ${selected.length} question${selected.length > 1 ? 's' : ''}`,
        moduleId: lesson.moduleId,
        lessonId: lesson.id,
        source: 'bank',
        isMockExam: false,
        questions: selected,
        startedAtMs: Date.now(),
      });
    },
    [handleStartSession, openQuizBuilder, questions, seenCounts, user]
  );

  const handleSelectSearchTarget = useCallback(
    (target: SearchTarget) => {
      if (target.kind === 'module') {
        if (target.action === 'practice') {
          openQuizBuilder({ moduleId: target.moduleId });
        } else {
          handleOpenModule(target.moduleId);
        }
        return;
      }
      if (target.kind === 'lesson') {
        const found = lessons.find((l) => l.id === target.lessonId);
        if (found) {
          if (target.action === 'practice') {
            handleQuickPracticeLesson(found);
          } else if (target.action === 'polycop') {
            setActiveTab('polycops');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else {
            handleOpenLessonDirect(found);
          }
        }
        return;
      }
      if (target.kind === 'question_focus') {
        const q = questions.find((item) => item.id === target.questionId);
        if (q) {
          const siblings = questions.filter(
            (item) =>
              item.id !== q.id &&
              item.options.length >= 2 &&
              item.correctIndices.length >= 1 &&
              ((q.lessonId && item.lessonId === q.lessonId) ||
                (!q.lessonId && q.moduleId && item.moduleId === q.moduleId))
          );
          const extra = prioritizeQuestions(siblings, seenCounts, 9);
          const picked = [q, ...extra];
          handleStartSession({
            id: `search_q_${q.id}_${Date.now()}`,
            title: q.lessonTitle || q.moduleTitle || 'Question ciblée',
            subtitle: `${picked.length} question${picked.length > 1 ? 's' : ''}`,
            moduleId: q.moduleId,
            lessonId: q.lessonId,
            source: 'bank',
            isMockExam: false,
            questions: picked,
            startedAtMs: Date.now(),
          });
          return;
        }
      }
      if (target.kind === 'quiz') {
        const qDef = quizzes.find((q) => q.id === target.quizId);
        if (qDef) {
          const qMap = new Map(questions.map((q) => [q.id, q]));
          const qs = qDef.questionIds.map((id) => qMap.get(id)).filter((q): q is Question => Boolean(q));
          if (qs.length > 0) {
            handleStartSession({
              id: qDef.id,
              title: qDef.title,
              subtitle: qDef.moduleTitle || qDef.lessonTitle,
              moduleId: qDef.moduleId,
              lessonId: qDef.lessonId,
              source: qDef.source === 'ai' ? 'ai' : 'bank',
              isMockExam: false,
              questions: qs,
              startedAtMs: Date.now(),
            });
            return;
          }
        }
        setActiveTab('qcm');
        return;
      }
      if (target.kind === 'polycop') {
        setActiveTab('polycops');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [
      handleOpenLessonDirect,
      handleOpenModule,
      handleQuickPracticeLesson,
      handleStartSession,
      lessons,
      openQuizBuilder,
      questions,
      quizzes,
      seenCounts,
    ]
  );

  const handleToggleLessonComplete = async (
    lessonId: string,
    markDone: boolean,
    isUndo = false
  ) => {
    if (!user || !profile) return;
    const prevProfile = profile;
    const optimistic: UserProfile = {
      ...profile,
      completedLessonIds: (() => {
        const set = new Set(profile.completedLessonIds);
        if (markDone) set.add(lessonId);
        else set.delete(lessonId);
        return Array.from(set);
      })(),
    };
    setProfile(optimistic);
    void writeCachedProfile(optimistic);

    if (!navigator.onLine) {
      const q = enqueueToggleLesson(user.uid, lessonId, markDone);
      setSyncQueueCount(q.count);
      setSyncQueueError(q.lastError);
      setPendingSync(user.uid, true);
      setHasPendingSync(true);
      showToast(
        markDone
          ? 'Leçon marquée lue hors ligne (en file de sync).'
          : 'Modification enregistrée hors ligne (en file de sync).'
      );
      return;
    }

    try {
      await toggleLessonCompletion(user.uid, lessonId, markDone);
      if (isUndo) {
        showToast('Action rétablie.');
      } else {
        showToast(
          markDone ? 'Leçon marquée comme lue.' : 'Leçon retirée des terminées.',
          {
            undoLabel: 'Rétablir',
            onUndo: () => {
              void handleToggleLessonComplete(lessonId, !markDone, true);
            },
          }
        );
      }
    } catch (err) {
      const q = enqueueToggleLesson(user.uid, lessonId, markDone);
      setSyncQueueCount(q.count);
      setSyncQueueError(q.lastError);
      setPendingSync(user.uid, true);
      setHasPendingSync(true);
      showToast(
        `${formatFriendlyFirestoreError(err)} Enregistré localement pour synchronisation.`
      );
      void prevProfile;
    }
  };

  const handleUpdateProfile = useCallback(
    async (updates: { displayName: string; track: string; avatarId: AvatarPresetId }) => {
      if (!user || !profile) return;
      personalPrefs.setAvatarId(updates.avatarId);

      const cleanName = updates.displayName.trim().slice(0, 60) || profile.displayName;
      const cleanTrack = normalizeTrack(updates.track.trim().slice(0, 24) || DEFAULT_TRACK);
      const nextLocal: UserProfile = {
        ...profile,
        displayName: cleanName,
        track: cleanTrack,
        initials: cleanName
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() || '')
          .join('') || profile.initials,
      };
      setProfile(nextLocal);
      void writeCachedProfile(nextLocal);

      if (!navigator.onLine) {
        const q = enqueueUpdateProfile(user.uid, {
          displayName: cleanName,
          track: cleanTrack,
          email: profile.email || user.email || undefined,
        });
        setSyncQueueCount(q.count);
        setSyncQueueError(q.lastError);
        setPendingSync(user.uid, true);
        setHasPendingSync(true);
        showToast('Profil mis à jour localement (en file de sync).');
        return;
      }

      try {
        const saved = await updateUserProfileDetails(user.uid, {
          displayName: cleanName,
          track: cleanTrack,
          email: profile.email || user.email || undefined,
        });
        const merged: UserProfile = {
          ...nextLocal,
          displayName: saved.displayName,
          initials: saved.initials,
          track: saved.track,
        };
        setProfile(merged);
        void writeCachedProfile(merged);
        showToast('Profil mis à jour.');
      } catch (err) {
        const q = enqueueUpdateProfile(user.uid, {
          displayName: cleanName,
          track: cleanTrack,
          email: profile.email || user.email || undefined,
        });
        setSyncQueueCount(q.count);
        setSyncQueueError(q.lastError);
        setPendingSync(user.uid, true);
        setHasPendingSync(true);
        showToast(formatFriendlyFirestoreError(err));
      }
    },
    [personalPrefs, profile, showToast, user]
  );

  const handleResetAllOrders = useCallback(() => {
    personalPrefs.resetAllOrders();
    showToast('Ordre personnalisé réinitialisé.');
  }, [personalPrefs, showToast]);

  const handleCommitModuleOrder = useCallback(
    async (orderedIds: string[]) => {
      if (!adminAccess) {
        personalPrefs.commitModuleOrder(orderedIds, true);
        return;
      }
      personalPrefs.dismissReorderHint();
      const seen = new Set(orderedIds);
      const tailIds = modules.filter((m) => !seen.has(m.id)).map((m) => m.id);
      const fullIds = [...orderedIds, ...tailIds];
      const rank = new Map(fullIds.map((id, idx) => [id, idx + 1]));
      const nextModules = modules
        .map((m) => ({ ...m, sortOrder: rank.get(m.id) ?? m.sortOrder ?? 9999 }))
        .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));

      setModules(nextModules);
      void readCachedStudyBundle().then((cached) => {
        if (cached) {
          void writeCachedStudyBundle({ ...cached, modules: nextModules });
        }
      });

      try {
        await saveModulesOrder(fullIds);
        showToast('Ordre des modules enregistré.');
      } catch (err) {
        showToast(formatFriendlyFirestoreError(err));
      }
    },
    [adminAccess, modules, personalPrefs, showToast]
  );

  const handleCommitLessonOrder = useCallback(
    async (moduleId: string, orderedIds: string[]) => {
      if (!adminAccess) {
        personalPrefs.commitLessonOrder(moduleId, orderedIds, true);
        return;
      }
      personalPrefs.dismissReorderHint();
      const rank = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
      const nextLessons = lessons
        .map((l) => {
          const nextSort = rank.get(l.id);
          return nextSort !== undefined ? { ...l, sortOrder: nextSort } : l;
        })
        .sort(
          (a, b) =>
            (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
            a.title.localeCompare(b.title, 'fr')
        );

      setLessons(nextLessons);
      void readCachedStudyBundle().then((cached) => {
        if (cached) {
          void writeCachedStudyBundle({ ...cached, lessons: nextLessons });
        }
      });

      try {
        await saveLessonsOrder(orderedIds);
        showToast('Ordre des cours enregistré.');
      } catch (err) {
        showToast(formatFriendlyFirestoreError(err));
      }
    },
    [adminAccess, lessons, personalPrefs, showToast]
  );

  const handlePracticeLesson = (lesson: Lesson) => {
    openQuizBuilder({ moduleId: lesson.moduleId, lessonId: lesson.id });
  };

  const handleSaveQuizAttempt = async (result: {
    score: number;
    total: number;
    answeredCount: number;
    answersMap: Record<string, number[]>;
  }) => {
    if (!user || !activeSession) return;
    if (activeSession.sharedQuizId) {
      const nextProgress = saveSharedQuizProgressEntry(user.uid, activeSession.sharedQuizId, {
        status: 'completed',
        answers: result.answersMap,
        idkIds: [],
        answeredCount: result.answeredCount,
        total: result.total,
        score: result.score,
        grade20: formatMoroccanGrade(result.score, result.total),
        updatedAt: Date.now(),
      });
      setSharedQuizProgress(nextProgress);
    }
    const attemptDocId = makeAttemptDocId(activeSession.id, activeSession.startedAtMs);
    const createdAtMs = Date.now();
    const displayName = profile?.displayName || user.displayName || 'Étudiant';
    const localAttempt: AttemptRecord = {
      id: attemptDocId,
      quizId: activeSession.id,
      title: activeSession.title,
      moduleId: activeSession.moduleId,
      lessonId: activeSession.lessonId,
      score: result.score,
      total: result.total,
      source: activeSession.source,
      createdAt: createdAtMs,
    };

    const appendAttemptLocal = (att: AttemptRecord) => {
      setAttempts((prev) => {
        if (prev.some((x) => x.id === att.id)) return prev;
        const next = [att, ...prev];
        void writeCachedAttempts(user.uid, next);
        return next;
      });
    };

    if (!navigator.onLine) {
      appendAttemptLocal(localAttempt);
      const q = enqueueSaveAttempt(user.uid, {
        attemptDocId,
        displayName,
        quizId: activeSession.id,
        title: activeSession.title,
        moduleId: activeSession.moduleId,
        lessonId: activeSession.lessonId,
        score: result.score,
        total: result.total,
        answeredCount: result.answeredCount,
        source: activeSession.source,
        answersMap: result.answersMap,
        createdAtMs,
      });
      setSyncQueueCount(q.count);
      setSyncQueueError(q.lastError);
      setPendingSync(user.uid, true);
      setHasPendingSync(true);
      showToast('Score enregistré localement (sera synchronisé dès le retour du réseau).');
      return;
    }

    try {
      const saved = await saveAttemptIdempotent({
        attemptDocId,
        uid: user.uid,
        displayName,
        quizId: activeSession.id,
        title: activeSession.title,
        moduleId: activeSession.moduleId,
        lessonId: activeSession.lessonId,
        score: result.score,
        total: result.total,
        answeredCount: result.answeredCount,
        source: activeSession.source,
        answersMap: result.answersMap,
        createdAtMs,
      });
      appendAttemptLocal(saved);
    } catch {
      appendAttemptLocal(localAttempt);
      const q = enqueueSaveAttempt(user.uid, {
        attemptDocId,
        displayName,
        quizId: activeSession.id,
        title: activeSession.title,
        moduleId: activeSession.moduleId,
        lessonId: activeSession.lessonId,
        score: result.score,
        total: result.total,
        answeredCount: result.answeredCount,
        source: activeSession.source,
        answersMap: result.answersMap,
        createdAtMs,
      });
      setSyncQueueCount(q.count);
      setSyncQueueError(q.lastError);
      setPendingSync(user.uid, true);
      setHasPendingSync(true);
      showToast('Score sauvegardé localement (synchronisation en attente).');
    }
  };

  if (!authReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg)]">
        <div className="flex flex-col items-center gap-3.5">
          <img
            src="/icon.svg"
            alt="Mon Cahier"
            className="h-14 w-14 rounded-[16px] border border-[var(--outline)]"
          />
          <p className="font-editorial text-xl font-bold text-[var(--ink)]">Mon Cahier</p>
          <TriSpinLoader size={22} className="text-[var(--cours)]" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        onSignIn={handleSignIn}
        loading={authLoading}
        error={authError}
        isOnline={isOnline}
        pwa={pwa}
      />
    );
  }

  if (activeSession) {
    return (
      <QuizPlayer
        session={activeSession}
        showArabicTips={showArabicTips}
        initialAnswers={activeDraftSeed?.answers}
        initialIdkIds={activeDraftSeed?.idkIds}
        initialSubmitted={activeDraftSeed?.submitted}
        initialQuestionId={activeDraftSeed?.questionId}
        bookmarkedQuestionIds={bookmarkedQuestionIds}
        onToggleQuestionBookmark={handleToggleQuestionBookmark}
        onDraftChange={(draft) => {
          if (!user) return;
          const now = Date.now();
          const nextDraft: ActiveQuizDraft = {
            session: activeSession,
            answers: draft.answers,
            idkIds: draft.idkIds,
            updatedAt: now,
          };
          saveActiveQuizDraft(user.uid, nextDraft);
          setActiveQuizDraft(nextDraft);
          if (activeSession.sharedQuizId) {
            const answeredSet = new Set<string>();
            for (const [qId, vals] of Object.entries(draft.answers)) {
              if (vals.length > 0) answeredSet.add(qId);
            }
            for (const qId of draft.idkIds) {
              answeredSet.add(qId);
            }
            if (answeredSet.size > 0) {
              const nextProgress = saveSharedQuizProgressEntry(
                user.uid,
                activeSession.sharedQuizId,
                {
                  status: 'paused',
                  answers: draft.answers,
                  idkIds: draft.idkIds,
                  answeredCount: answeredSet.size,
                  total: activeSession.questions.length,
                  updatedAt: now,
                }
              );
              setSharedQuizProgress(nextProgress);
            }
          }
        }}
        onMistakesUpdated={(outcomes) => {
          if (!user) return;
          const nextMistakes = recordMistakeResults(user.uid, {
            questions: activeSession.questions,
            outcomes,
            isMistakeReview: Boolean(activeSession.isMistakeReview),
          });
          const nextMastered = new Set(updateMasteredQuestionsFromOutcomes(user.uid, outcomes));
          setMistakes(nextMistakes);
          setMasteredIds(nextMastered);
          clearActiveQuizDraft(user.uid);
          setActiveQuizDraft(null);
          setActiveDraftSeed(null);
        }}
        onRetryMistakesOnly={(wrongQs) => {
          handleStartSession({
            id: `retry_mistakes_${Date.now()}`,
            title: 'Révision de mes erreurs',
            subtitle: activeSession.subtitle,
            moduleId: activeSession.moduleId,
            lessonId: activeSession.lessonId,
            source: 'bank',
            isMockExam: false,
            isMistakeReview: true,
            questions: wrongQs,
            startedAtMs: Date.now(),
          });
        }}
        onNewSeriesSameLesson={(lessonId, moduleId) => {
          const pool = lessonId
            ? questions.filter((q) => q.lessonId === lessonId && q.options.length >= 2 && q.correctIndices.length >= 1)
            : moduleId
            ? questions.filter((q) => q.moduleId === moduleId && q.options.length >= 2 && q.correctIndices.length >= 1)
            : questions.filter((q) => q.options.length >= 2 && q.correctIndices.length >= 1);
          const smart = selectSmartQuestions(
            pool,
            seenCounts,
            masteredIds,
            wrongQuestionIds,
            Math.min(20, pool.length)
          );
          if (smart.questions.length === 0) {
            setActiveSession(null);
            openQuizBuilder({ moduleId, lessonId });
            return;
          }
          const lessonTitle = lessonId
            ? lessons.find((l) => l.id === lessonId)?.title
            : undefined;
          const modTitle = moduleId
            ? modules.find((m) => m.id === moduleId)?.title
            : undefined;
          const sharedId = makeSharedQuizId(user.uid);
          if (user && (lessonId || moduleId)) {
            const derivedLessonIds = lessonId
              ? [lessonId]
              : Array.from(
                  new Set(
                    smart.questions
                      .map((q) => q.lessonId)
                      .filter((id): id is string => Boolean(id))
                  )
                );
            handleSharedQuizCreated({
              id: sharedId,
              scope: lessonId ? 'lesson' : 'module_exam',
              moduleId: moduleId || lessons.find((l) => l.id === lessonId)?.moduleId || 'general',
              lessonId: lessonId || undefined,
              lessonIds: derivedLessonIds.length > 0 ? derivedLessonIds : [moduleId || 'general'],
              format: 'Mixte',
              questionIds: smart.questions.map((q) => q.id),
              questionCount: smart.questions.length,
              creatorUid: user.uid,
              creatorName: profile?.displayName || user.displayName || 'Étudiant',
              createdAt: Date.now(),
              visibility: 'public',
            });
          }
          handleStartSession({
            id: `shared_${sharedId}`,
            sharedQuizId: sharedId,
            title: lessonTitle || modTitle || 'Nouvelle série',
            subtitle: modTitle,
            moduleId,
            lessonId,
            source: 'bank',
            isMockExam: false,
            questions: smart.questions,
            startedAtMs: Date.now(),
          });
        }}
        onExit={() => {
          setActiveDraftSeed(null);
          setActiveSession(null);
        }}
        onBackToModules={() => {
          setActiveDraftSeed(null);
          setActiveSession(null);
          setCourseSubView('modules');
          setActiveTab('modules');
          window.scrollTo({ top: 0, behavior: 'auto' });
        }}
        onReadCourse={(lessonId, moduleId, ctx) => {
          const snapshot = {
            session: activeSession,
            answers: ctx?.answers || {},
            idkIds: ctx?.idkIds || [],
            submitted: Boolean(ctx?.submitted),
            questionId: ctx?.questionId,
          };
          setActiveDraftSeed(null);
          setActiveSession(null);
          if (lessonId) {
            const target = lessons.find((l) => l.id === lessonId);
            if (target) {
              handleOpenLessonDirect(target);
              setQuizReturnContext(snapshot);
              return;
            }
          }
          if (moduleId) {
            handleOpenModule(moduleId);
            setQuizReturnContext(snapshot);
          } else {
            setQuizReturnContext(null);
            setCourseSubView('modules');
            setActiveTab('modules');
          }
        }}
        onFlushDraft={(draft) => {
          void saveDraftQuizProgress({
            uid: user.uid,
            displayName: profile?.displayName || user.displayName || 'Étudiant',
            quizId: activeSession.id,
            answeredCount: draft.answeredCount,
            total: draft.total,
            answersMap: draft.answersMap,
          });
        }}
        onSaveAttempt={handleSaveQuizAttempt}
        reporterUid={user.uid}
        reporterEmail={user.email || undefined}
      />
    );
  }

  return (
    <>
      <NavigationShell
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (tab === 'admin' && !adminAccess) return;
          if (tab === activeTab) {
            if (tab === 'modules' && courseSubView === 'reader') {
              setCourseSubView('modules');
              setPendingLessonId(null);
              setOpenReaderOnJump(false);
            }
            tabScrollRef.current[tab] = 0;
            window.scrollTo({ top: 0, behavior: 'smooth' });
            return;
          }
          tabScrollRef.current[activeTab] = window.scrollY;
          setActiveTab(tab);
          requestAnimationFrame(() => {
            window.scrollTo({ top: tabScrollRef.current[tab] || 0, behavior: 'auto' });
          });
        }}
        isAdmin={adminAccess}
        isOnline={isOnline}
        showDarijaLabels={darijaLabels}
        offlineStats={offlineStats}
        syncing={syncing}
        syncConfirmed={syncConfirmed}
        onSync={() => void loadStudyData(user, true)}
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        onOpenSettings={() => {
          setSettingsSubView('main');
          setSettingsOpen(true);
        }}
        onOpenEditProfile={() => {
          setSettingsSubView('profile');
          setSettingsOpen(true);
        }}
        profile={profile}
        photoURL={user.photoURL}
        customPhotoUrl={personalPrefs.customAvatarDataUrl}
        avatarId={personalPrefs.avatarId}
        pwa={pwa}
      >
        {(updateNotice || swUpdateReady) && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-[16px] border border-[var(--gold)]/40 bg-[var(--gold-soft)]/55 px-4 py-2.5 text-xs text-[var(--ink)]"
          >
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                {updateNotice
                  ? `Mise à jour disponible${updateNotice.versionName ? ` (v${updateNotice.versionName})` : ''}`
                  : 'Nouvelle version de l’application prête'}
              </p>
              {updateNotice?.message && (
                <p className="mt-0.5 text-[11px] text-[var(--muted)]">{updateNotice.message}</p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {updateNotice && updateNotice.url && isValidHttpsUrl(updateNotice.url) ? (
                <a
                  href={updateNotice.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-[10px] bg-[var(--primary)] px-3 py-1.5 text-[11px] font-bold text-[var(--on-primary)]"
                >
                  Voir
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="rounded-[10px] bg-[var(--primary)] px-3 py-1.5 text-[11px] font-bold text-[var(--on-primary)]"
                >
                  Actualiser
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (updateNotice) {
                    saveDismissedUpdateCode(updateNotice.versionCode);
                    setUpdateNotice(null);
                  }
                  setSwUpdateReady(false);
                }}
                className="rounded-[10px] border border-[var(--outline)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--muted)]"
              >
                Plus tard
              </button>
            </div>
          </div>
        )}

        {loadErrors.length > 0 && (
          <div
            role="alert"
            className="mb-4 flex flex-col gap-2.5 rounded-[16px] border border-[var(--mistake)]/35 bg-[var(--mistake-soft)] px-4 py-3 text-xs text-[var(--mistake)] sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="font-semibold">Impossible de charger certains contenus</p>
              <p className="mt-0.5 break-words opacity-90">{loadErrors.join(' · ')}</p>
            </div>
            <button
              type="button"
              onClick={() => void loadStudyData(user, true)}
              className="mc-press min-h-[38px] shrink-0 rounded-[12px] bg-[var(--mistake)] px-3.5 text-xs font-semibold text-white transition hover:opacity-90 dark:text-[#171012]"
            >
              Réessayer
            </button>
          </div>
        )}

        {activeTab === 'modules' ? (
          courseSubView === 'reader' && !(dataLoading && modules.length === 0) ? (
            <CourseReaderView
              modules={orderedModules}
              lessons={lessons}
              completedLessonIds={completedLessonIds}
              cachedOfflineIds={cachedOfflineIds}
              selectedModuleId={courseModuleId}
              isAdmin={adminAccess}
              initialLessonId={pendingLessonId}
              openReaderOnMount={openReaderOnJump}
              lessonQuestionCounts={lessonQuestionCounts}
              lessonQuestionIdsMap={lessonQuestionIdsMap}
              attempts={attempts}
              seenCounts={seenCounts}
              lessonPages={lessonPages}
              onLessonPageChange={handleLessonPageChange}
              readerPrefs={readerPrefs}
              onReaderPrefsChange={handleReaderPrefsChange}
              isPageBookmarked={isPageBookmarked}
              onTogglePageBookmark={handleTogglePageBookmark}
              onDownloadModuleOffline={(moduleId) => void handleDownloadModuleOffline(moduleId)}
              moduleDownloadState={moduleDownloadState}
              onCancelModuleDownload={handleCancelModuleDownload}
              reorderHintSeen={personalPrefs.prefs.reorderHintSeen}
              hasCustomLessonOrderForModule={(id) =>
                adminAccess ? false : personalPrefs.hasCustomLessonOrderForModule(id)
              }
              applyLessonOrder={personalPrefs.applyLessonOrder}
              onCommitLessonOrder={(moduleId, orderedIds) =>
                void handleCommitLessonOrder(moduleId, orderedIds)
              }
              onMoveLessonByStep={personalPrefs.moveLessonByStep}
              onResetLessonsOrderForModule={personalPrefs.resetLessonsOrderForModule}
              onDismissReorderHint={personalPrefs.dismissReorderHint}
              onConsumeInitialLesson={() => {
                setPendingLessonId(null);
                setOpenReaderOnJump(false);
              }}
              onLessonOpen={handleLessonOpened}
              onChangeModuleId={setCourseModuleId}
              onBackToModules={() => {
                setQuizReturnContext(null);
                setCourseSubView('modules');
              }}
              onToggleComplete={handleToggleLessonComplete}
              onPracticeLesson={handlePracticeLesson}
              onQuickPracticeLesson={handleQuickPracticeLesson}
              onOpenQuickQuiz={(lesson) => setQuickQuizLesson(lesson)}
              onBackToQuiz={
                quizReturnContext
                  ? () => {
                      const ctx = quizReturnContext;
                      setQuizReturnContext(null);
                      setActiveDraftSeed({
                        answers: ctx.answers,
                        idkIds: ctx.idkIds,
                        submitted: ctx.submitted,
                        questionId: ctx.questionId,
                      });
                      setActiveSession(ctx.session);
                    }
                  : undefined
              }
              backToQuizLabel={
                quizReturnContext?.questionId
                  ? `Revenir au quiz (Q${
                      Math.max(
                        1,
                        quizReturnContext.session.questions.findIndex(
                          (q) => q.id === quizReturnContext.questionId
                        ) + 1
                      )
                    })`
                  : 'Revenir au quiz'
              }
              onRefreshData={() => loadStudyData(user, true)}
              onNotify={(msg) => showToast(msg)}
            />
          ) : (
            <ModulesView
              uid={user.uid}
              studentName={profile?.displayName || user.displayName || ''}
              modules={orderedModules}
              lessons={lessons}
              quizzes={quizzes}
              questions={questions}
              completedLessonIds={completedLessonIds}
              lastLesson={lastLesson}
              isLoading={dataLoading || !hasHydrated}
              isOnline={isOnline}
              isAdmin={adminAccess}
              lessonQuestionCounts={lessonQuestionCounts}
              recentItems={recentItems}
              activeQuizDraft={activeQuizDraft}
              lessonPages={lessonPages}
              pinnedModuleIds={pinnedModuleIds}
              mistakeCount={mistakeCount}
              dailyReviews={dailyReviews}
              moduleDownloadState={moduleDownloadState}
              onSelectSearchTarget={handleSelectSearchTarget}
              onTogglePinModule={handleTogglePinModule}
              onResumeDraft={handleResumeDraft}
              onAbandonDraft={handleAbandonDraft}
              onOpenMistakes={handleReviewMistakes}
              onQuickReview={handleQuickReview}
              onDismissReview={handleDismissReview}
              onDownloadModuleOffline={(moduleId) => void handleDownloadModuleOffline(moduleId)}
              onCancelModuleDownload={handleCancelModuleDownload}
              hasCustomModuleOrder={adminAccess ? false : personalPrefs.hasCustomModuleOrder}
              hasCustomLessonOrderForModule={(id) =>
                adminAccess ? false : personalPrefs.hasCustomLessonOrderForModule(id)
              }
              reorderHintSeen={personalPrefs.prefs.reorderHintSeen}
              onToggleLessonComplete={handleToggleLessonComplete}
              onCommitModuleOrder={(orderedIds) => void handleCommitModuleOrder(orderedIds)}
              onMoveModuleByStep={personalPrefs.moveModuleByStep}
              onResetModuleOrder={personalPrefs.resetModuleOrder}
              onResetLessonsOrderForModule={personalPrefs.resetLessonsOrderForModule}
              onDismissReorderHint={personalPrefs.dismissReorderHint}
              onOpenModule={handleOpenModule}
              onOpenLesson={handleOpenLessonDirect}
              onPracticeModule={(moduleId) => openQuizBuilder({ moduleId })}
              onPracticeLesson={handlePracticeLesson}
              onOpenQuickQuiz={(lesson) => setQuickQuizLesson(lesson)}
              onRefreshData={() => loadStudyData(user, true)}
              onNotify={(msg) => showToast(msg)}
            />
          )
        ) : (dataLoading || !hasHydrated) && modules.length === 0 ? (
          <div className="space-y-4 mc-animate-in">
            <div className="flex items-center gap-2.5 px-1 text-sm font-medium text-[var(--muted)]">
              <TriSpinLoader size={18} className="text-[var(--accent)]" />
              <span>Chargement de vos cours…</span>
            </div>
            <div className="mc-skeleton h-36 rounded-[24px]" />
            <div className="mc-skeleton h-20 rounded-[18px]" />
            <div className="mc-skeleton h-20 rounded-[18px]" />
          </div>
        ) : activeTab === 'qcm' ? (
          <QcmHubView
            uid={user.uid}
            modules={orderedModules}
            lessons={lessons}
            questions={questions}
            quizzes={quizzes}
            exams={exams}
            attempts={attempts}
            sharedQuizzes={sharedQuizzes}
            sharedQuizProgress={sharedQuizProgress}
            seenCounts={seenCounts}
            isAdmin={adminAccess}
            onOpenBuilder={openQuizBuilder}
            onOpenQuickQuiz={(lesson) => setQuickQuizLesson(lesson)}
            onDeleteSharedQuiz={handleDeleteSharedQuiz}
            onStartSession={(session, seed) => handleStartSession(session, seed)}
          />
        ) : activeTab === 'polycops' ? (
          <PolycopsView
            uid={user.uid}
            creatorName={profile?.displayName || user.displayName || 'Étudiant'}
            trackLabel={normalizeTrack(profile?.track || DEFAULT_TRACK)}
            modules={orderedModules}
            lessons={lessons}
            questions={questions}
            quizzes={quizzes}
            recentItems={recentItems}
            onSelectSearchTarget={handleSelectSearchTarget}
            completedLessonIds={completedLessonIds}
            applyLessonOrder={personalPrefs.applyLessonOrder}
            hasCustomLessonOrderForModule={personalPrefs.hasCustomLessonOrderForModule}
          />
        ) : activeTab === 'admin' && adminAccess ? (
          <Suspense
            fallback={
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--muted)]">
                <TriSpinLoader size={18} className="text-[var(--primary)]" />
                <span>Chargement Administration…</span>
              </div>
            }
          >
            <AdminView
              adminEmail={user.email || ''}
              adminUid={user.uid}
              modules={modules}
              lessons={lessons}
              questions={questions}
              quizzes={quizzes}
              exams={exams}
              studentCount={studentCount}
              questionsVersion={syncConfig?.questionsVersion}
              isOnline={isOnline}
              aiState={aiState}
              aiRunning={aiRunning}
              onToggleAiSetting={handleToggleAiSetting}
              onRunManualAi={(lessonId) => void triggerAiBatch('manual', lessonId)}
              onImportSuccess={() => loadStudyData(user, true)}
            />
          </Suspense>
        ) : null}
      </NavigationShell>

      {/* Compact Liquid Glass Examen Module Creator Sheet */}
      <QuizBuilderSheet
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        uid={user.uid}
        creatorName={profile?.displayName || user.displayName || 'Étudiant'}
        modules={modules}
        lessons={lessons}
        questions={questions}
        seenCounts={seenCounts}
        masteredIds={masteredIds}
        wrongIds={wrongQuestionIds}
        initialLessonId={builderLessonId}
        initialModuleId={builderModuleId}
        onSharedQuizCreated={handleSharedQuizCreated}
        onLaunch={(session) => handleStartSession(session)}
      />

      {/* Minimal Liquid Glass Single-Lesson Quiz Creator Sheet */}
      <QuickLessonQuizSheet
        open={Boolean(quickQuizLesson)}
        lesson={quickQuizLesson}
        modules={modules}
        questions={questions}
        seenCounts={seenCounts}
        masteredIds={masteredIds}
        wrongIds={wrongQuestionIds}
        creatorName={profile?.displayName || user.displayName || 'Étudiant'}
        uid={user.uid}
        onClose={() => setQuickQuizLesson(null)}
        onSharedQuizCreated={handleSharedQuizCreated}
        onLaunch={(session) => handleStartSession(session)}
      />

      {/* Swipeable Liquid Glass Settings Sheet */}
      <SettingsSheet
        open={settingsOpen}
        initialSubView={settingsSubView}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsSubView('main');
        }}
        profile={profile}
        photoURL={user.photoURL}
        customPhotoUrl={personalPrefs.customAvatarDataUrl}
        onChangeCustomPhoto={(dataUrl) => personalPrefs.setCustomAvatarDataUrl(dataUrl)}
        avatarId={personalPrefs.avatarId}
        isAdmin={adminAccess}
        isOnline={isOnline}
        hasPendingSync={hasPendingSync}
        pendingSyncCount={syncQueueCount}
        pendingSyncError={syncQueueError}
        completedCount={completedLessonIds.size}
        totalLessons={lessons.length}
        attempts={attempts}
        lastSyncAt={lastSyncAt}
        offlineAvailableCount={offlineStats.availableCount}
        offlineLessons={offlineLessons}
        questions={questions}
        onOpenLesson={(lesson) => {
          setSettingsOpen(false);
          handleOpenLessonDirect(lesson);
        }}
        bookmarks={bookmarks}
        onOpenBookmarkedPage={handleOpenBookmarkedPage}
        onRemoveBookmark={handleRemoveBookmark}
        showDarijaLabels={darijaLabels}
        onToggleDarijaLabels={handleToggleDarijaLabels}
        onOpenOnboarding={() => {
          setSettingsOpen(false);
          setOnboardingOpen(true);
        }}
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        showArabicTips={showArabicTips}
        onToggleArabicTips={() => setShowArabicTips((prev) => !prev)}
        largeText={largeText}
        onToggleLargeText={() => setLargeText((prev) => !prev)}
        motionEnabled={motionEnabled}
        onToggleMotion={() => setMotionEnabled((prev) => !prev)}
        hasCustomOrder={personalPrefs.hasAnyCustomOrder}
        onResetAllOrders={handleResetAllOrders}
        syncing={syncing}
        syncConfirmed={syncConfirmed}
        onSync={() => {
          void (async () => {
            await runQueueFlush(user.uid, true);
            await loadStudyData(user, true);
          })();
        }}
        onUpdateProfile={handleUpdateProfile}
        onSignOut={() => void handleSignOut()}
        onExportMyData={handleExportMyData}
        onDeleteAccount={handleDeleteAccount}
        deletingAccount={deletingAccount}
        pwa={pwa}
      />

      <OnboardingModal
        open={onboardingOpen}
        onComplete={() => {
          if (user) markOnboardingSeen(user.uid);
          setOnboardingOpen(false);
        }}
        onSkip={() => {
          if (user) markOnboardingSeen(user.uid);
          setOnboardingOpen(false);
        }}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="elevation-2 fixed bottom-24 left-1/2 z-50 flex max-w-[calc(100vw-40px)] -translate-x-1/2 items-center gap-2.5 rounded-[14px] !border-[#1E633D] !bg-[#072013] px-4 py-3 text-sm font-medium text-[#ECFDF3] dark:!border-[#4ADE80]/25 dark:!bg-[#0D2619] mc-animate-in sm:bottom-6"
        >
          <VerifyCheckIcon size={17} done animate className="!text-[#4ADE80]" />
          <span>{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.onUndo;
                setToast(null);
                if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
                fn?.();
              }}
              className="shrink-0 rounded-lg bg-white/12 px-2.5 py-1 text-xs font-semibold text-[#EEF3EF] transition hover:bg-white/20"
            >
              {toast.undoLabel || 'Rétablir'}
            </button>
          )}
        </div>
      )}
      {showSplash && (
        <FermiliSplashMorph onDone={handleSplashDone} motionEnabled={motionEnabled} />
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <MonCahierApp />
      </LanguageProvider>
    </ErrorBoundary>
  );
}
