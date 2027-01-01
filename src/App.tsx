/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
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
  ensureUserProfile,
  fetchAllPublicData,
  fetchMetadataOnly,
  fetchQuestionsBank,
  fetchStudentCount,
  fetchSyncConfig,
  fetchUserAttempts,
  saveAttemptAndProgress,
  saveDraftQuizProgress,
  toggleLessonCompletion,
  updateUserProfileDetails,
} from './lib/firestoreData';
import {
  clearQuotaBackoff,
  clearUserCache,
  isQuotaBackoffActive,
  listCachedPdfLessonIds,
  readCachedAttempts,
  readCachedProfile,
  readCachedStudyBundle,
  readLastLessonId,
  saveLastLessonId,
  setQuotaBackoff,
  writeCachedAttempts,
  writeCachedProfile,
  writeCachedStudyBundle,
} from './lib/localCache';
import { computeOfflineStats } from './lib/offlineStatus';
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
import { AdminView } from './components/AdminView';
import { TriSpinLoader, VerifyCheckIcon } from './components/MicroMotions';
import type { AvatarPresetId } from './lib/avatars';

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

  // Navigation & overlays
  const [activeTab, setActiveTab] = useState<NavTab>('modules');
  const [courseSubView, setCourseSubView] = useState<'modules' | 'reader'>('modules');
  const [courseModuleId, setCourseModuleId] = useState<string>('all');
  const [pendingLessonId, setPendingLessonId] = useState<string | null>(null);
  const [openReaderOnJump, setOpenReaderOnJump] = useState(false);
  const [lastLessonId, setLastLessonId] = useState<string | null>(() => readLastLessonId());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderLessonId, setBuilderLessonId] = useState<string | undefined>(undefined);
  const [builderModuleId, setBuilderModuleId] = useState<string | undefined>(undefined);
  const [activeSession, setActiveSession] = useState<ActiveQuizSession | null>(null);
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
    () => personalPrefs.applyModuleOrder(modules),
    [personalPrefs, modules]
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
      ?.setAttribute('content', darkMode ? '#0A110F' : '#F6F7F5');
    document
      .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
      ?.setAttribute('content', darkMode ? 'black' : 'default');
    try {
      localStorage.setItem('mc_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Smooth theme cross-fade toggle handler
  const handleToggleDarkMode = useCallback(() => {
    const root = document.documentElement;
    root.classList.add('theme-transitioning');
    if (themeTimerRef.current) window.clearTimeout(themeTimerRef.current);
    setDarkMode((prev) => !prev);
    themeTimerRef.current = window.setTimeout(() => {
      root.classList.remove('theme-transitioning');
    }, 360);
  }, []);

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

          const versionChanged =
            remoteVersion !== null && (cachedVersion === null || remoteVersion > cachedVersion);
          const questionsEmpty = cached.questions.length === 0;
          const metadataStale = now - cached.metadataSavedAt > METADATA_TTL_MS;
          const fallbackStale =
            remoteVersion === null && now - cached.savedAt > FALLBACK_FULL_TTL_MS;

          if (!versionChanged && !questionsEmpty && !metadataStale && !fallbackStale) {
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
            return;
          }

          // Only metadata expired (questions still up to date) -> fast small download!
          if (!versionChanged && !questionsEmpty && (metadataStale || fallbackStale)) {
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
              metadataSavedAt: now,
              savedAt: now,
            });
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

  // Autonomous AI QCU runner (Admin only)
  const triggerAiBatch = useCallback(
    async (trigger: AiTriggerKind) => {
      if (!user || !adminAccess || aiRunningRef.current || lessons.length === 0) return;
      aiRunningRef.current = true;
      setAiRunning(true);
      try {
        await runAiQcuBatch({
          trigger,
          user,
          modules,
          lessons,
          questions,
          prevState: aiStateRef.current,
          onStateChange: (next) => {
            aiStateRef.current = next;
            setAiState(next);
          },
          onBatchSaved: async (savedCount) => {
            await loadStudyData(user, true);
            showToast(`+${savedCount} nouveaux QCU générés et publiés.`);
          },
        });
      } finally {
        aiRunningRef.current = false;
        setAiRunning(false);
      }
    },
    [user, adminAccess, modules, lessons, questions, loadStudyData, showToast]
  );

  const handleToggleAiSetting = useCallback((key: 'nightlyEnabled' | 'appOpenEnabled') => {
    setAiState((prev) => {
      const next: AiGeneratorState = { ...prev, [key]: !prev[key] };
      aiStateRef.current = next;
      writeAiGeneratorState(next);
      return next;
    });
  }, []);

  // Trigger 1: App-Open check (Admin only, online-first, 10m cooldown / 1h after 429)
  useEffect(() => {
    if (!authReady || !user || !adminAccess || lessons.length === 0) return;
    if (appOpenCheckedRef.current) return;
    if (!navigator.onLine) return; // Never consume check while offline
    appOpenCheckedRef.current = true;

    const timer = window.setTimeout(() => {
      if (!navigator.onLine || aiRunningRef.current) return;
      if (shouldRunAppOpenTrigger(aiStateRef.current)) {
        void triggerAiBatch('open');
      }
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [authReady, user, adminAccess, lessons.length, isOnline, triggerAiBatch]);

  // Trigger 2: Nightly auto-run (22:00–06:00 local time, every 30 min while online)
  useEffect(() => {
    if (!authReady || !user || !adminAccess || lessons.length === 0) return;
    const interval = window.setInterval(() => {
      if (!navigator.onLine || aiRunningRef.current) return;
      if (shouldRunNightlyTrigger(aiStateRef.current)) {
        void triggerAiBatch('nightly');
      }
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [authReady, user, adminAccess, lessons.length, triggerAiBatch]);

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

  const handleSignOut = async () => {
    if (user) {
      void clearUserCache(user.uid);
    }
    await signOut(auth);
    setActiveTab('modules');
    setActiveSession(null);
    setBuilderOpen(false);
  };

  const handleOpenModule = (moduleId: string) => {
    tabScrollRef.current[activeTab] = window.scrollY;
    setCourseModuleId(moduleId);
    setPendingLessonId(null);
    setOpenReaderOnJump(false);
    setCourseSubView('reader');
    setActiveTab('modules');
    tabScrollRef.current.modules = 0;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenLessonDirect = (lesson: Lesson) => {
    tabScrollRef.current[activeTab] = window.scrollY;
    setCourseModuleId(lesson.moduleId || 'all');
    setPendingLessonId(lesson.id);
    setOpenReaderOnJump(true);
    setLastLessonId(lesson.id);
    saveLastLessonId(lesson.id);
    setCourseSubView('reader');
    setActiveTab('modules');
    tabScrollRef.current.modules = 0;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLessonOpened = useCallback((lessonId: string) => {
    setLastLessonId(lessonId);
    saveLastLessonId(lessonId);
  }, []);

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
      showToast(formatFriendlyFirestoreError(err));
      setProfile(prevProfile);
      void writeCachedProfile(prevProfile);
    }
  };

  const handleUpdateProfile = useCallback(
    async (updates: { displayName: string; track: string; avatarId: AvatarPresetId }) => {
      if (!user || !profile) return;
      personalPrefs.setAvatarId(updates.avatarId);

      const cleanName = updates.displayName.trim().slice(0, 60) || profile.displayName;
      const cleanTrack = updates.track.trim().slice(0, 24) || 'IPS1';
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
        showToast('Profil mis à jour localement (synchronisation en attente).');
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
        showToast(formatFriendlyFirestoreError(err));
      }
    },
    [personalPrefs, profile, showToast, user]
  );

  const handleResetAllOrders = useCallback(() => {
    personalPrefs.resetAllOrders();
    showToast('Ordre personnalisé réinitialisé.');
  }, [personalPrefs, showToast]);

  const openQuizBuilder = useCallback((opts?: { moduleId?: string; lessonId?: string }) => {
    setBuilderModuleId(opts?.moduleId);
    setBuilderLessonId(opts?.lessonId);
    setBuilderOpen(true);
  }, []);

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
    const saved = await saveAttemptAndProgress({
      uid: user.uid,
      displayName: profile?.displayName || user.displayName || 'Étudiant',
      quizId: activeSession.id,
      title: activeSession.title,
      moduleId: activeSession.moduleId,
      lessonId: activeSession.lessonId,
      score: result.score,
      total: result.total,
      answeredCount: result.answeredCount,
      source: activeSession.source,
      answersMap: result.answersMap,
    });
    setAttempts((prev) => {
      const next = [saved, ...prev];
      void writeCachedAttempts(user.uid, next);
      return next;
    });
  };

  if (!authReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg)]">
        <div className="flex flex-col items-center gap-4">
          <img src="/icon.svg" alt="Mon Cahier" className="h-14 w-14 rounded-2xl shadow-md" />
          <TriSpinLoader size={26} className="text-[var(--primary)]" />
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
        onExit={() => setActiveSession(null)}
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
        offlineStats={offlineStats}
        syncing={syncing}
        syncConfirmed={syncConfirmed}
        onSync={() => void loadStudyData(user, true)}
        onOpenSettings={() => setSettingsOpen(true)}
        profile={profile}
        photoURL={user.photoURL}
        avatarId={personalPrefs.avatarId}
        pwa={pwa}
      >
        {loadErrors.length > 0 && (
          <div
            role="alert"
            className="mb-4 flex flex-col gap-2 rounded-2xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger)] sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="font-bold">Impossible de charger certains contenus</p>
              <p className="mt-0.5 break-words opacity-90">{loadErrors.join(' · ')}</p>
            </div>
            <button
              type="button"
              onClick={() => void loadStudyData(user, true)}
              className="min-h-[38px] shrink-0 rounded-xl bg-[var(--danger)] px-3.5 text-xs font-semibold text-white transition hover:opacity-90"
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
              reorderHintSeen={personalPrefs.prefs.reorderHintSeen}
              hasCustomLessonOrderForModule={personalPrefs.hasCustomLessonOrderForModule}
              applyLessonOrder={personalPrefs.applyLessonOrder}
              onCommitLessonOrder={(moduleId, orderedIds) =>
                personalPrefs.commitLessonOrder(moduleId, orderedIds, true)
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
              onBackToModules={() => setCourseSubView('modules')}
              onToggleComplete={handleToggleLessonComplete}
              onPracticeLesson={handlePracticeLesson}
              onRefreshData={() => loadStudyData(user, true)}
              onNotify={(msg) => showToast(msg)}
            />
          ) : (
            <ModulesView
              modules={orderedModules}
              lessons={lessons}
              completedLessonIds={completedLessonIds}
              lastLesson={lastLesson}
              isLoading={dataLoading || !hasHydrated}
              isOnline={isOnline}
              isAdmin={adminAccess}
              lessonQuestionCounts={lessonQuestionCounts}
              hasCustomModuleOrder={personalPrefs.hasCustomModuleOrder}
              hasCustomLessonOrderForModule={personalPrefs.hasCustomLessonOrderForModule}
              reorderHintSeen={personalPrefs.prefs.reorderHintSeen}
              onToggleLessonComplete={handleToggleLessonComplete}
              onCommitModuleOrder={(orderedIds) => personalPrefs.commitModuleOrder(orderedIds, true)}
              onMoveModuleByStep={personalPrefs.moveModuleByStep}
              onResetModuleOrder={personalPrefs.resetModuleOrder}
              onResetLessonsOrderForModule={personalPrefs.resetLessonsOrderForModule}
              onDismissReorderHint={personalPrefs.dismissReorderHint}
              onOpenModule={handleOpenModule}
              onOpenLesson={handleOpenLessonDirect}
              onPracticeModule={(moduleId) => openQuizBuilder({ moduleId })}
              onPracticeLesson={handlePracticeLesson}
              onRefreshData={() => loadStudyData(user, true)}
              onNotify={(msg) => showToast(msg)}
            />
          )
        ) : (dataLoading || !hasHydrated) && modules.length === 0 ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2.5 px-1 text-sm font-semibold text-[var(--muted)]">
              <TriSpinLoader size={18} className="text-[var(--primary)]" />
              <span>Chargement de vos cours…</span>
            </div>
            <div className="h-40 animate-pulse rounded-[26px] bg-[var(--surface-variant)]" />
            <div className="h-22 animate-pulse rounded-[22px] bg-[var(--surface)]" />
            <div className="h-22 animate-pulse rounded-[22px] bg-[var(--surface)]" />
          </div>
        ) : activeTab === 'qcm' ? (
          <QcmHubView
            modules={orderedModules}
            questions={questions}
            quizzes={quizzes}
            exams={exams}
            attempts={attempts}
            isAdmin={adminAccess}
            onOpenBuilder={openQuizBuilder}
            onStartSession={(session) => {
              setActiveSession(session);
              window.scrollTo({ top: 0, behavior: 'auto' });
            }}
          />
        ) : activeTab === 'polycops' ? (
          <PolycopsView
            modules={orderedModules}
            lessons={lessons}
            completedLessonIds={completedLessonIds}
          />
        ) : activeTab === 'admin' && adminAccess ? (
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
            onRunManualAi={() => void triggerAiBatch('manual')}
            onImportSuccess={() => loadStudyData(user, true)}
          />
        ) : null}
      </NavigationShell>

      {/* Compact Liquid Glass Quiz Builder Sheet */}
      <QuizBuilderSheet
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        modules={modules}
        lessons={lessons}
        questions={questions}
        initialLessonId={builderLessonId}
        initialModuleId={builderModuleId}
        onLaunch={(session) => {
          setActiveSession(session);
          window.scrollTo({ top: 0, behavior: 'auto' });
        }}
      />

      {/* Swipeable Liquid Glass Settings Sheet */}
      <SettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        profile={profile}
        photoURL={user.photoURL}
        avatarId={personalPrefs.avatarId}
        isAdmin={adminAccess}
        completedCount={completedLessonIds.size}
        totalLessons={lessons.length}
        attemptCount={attempts.length}
        offlineAvailableCount={offlineStats.availableCount}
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
        onSync={() => void loadStudyData(user, true)}
        onUpdateProfile={handleUpdateProfile}
        onSignOut={() => void handleSignOut()}
        pwa={pwa}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-1/2 z-50 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-[#D4AF6A]/45 bg-[#063226] px-4 py-3 text-sm font-medium text-[#FFFEFA] shadow-xl sm:bottom-6"
        >
          <VerifyCheckIcon size={17} done animate className="!text-[#4BE38D]" />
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
              className="shrink-0 rounded-lg bg-white/14 px-2.5 py-1 text-xs font-bold text-[#F2D79A] transition hover:bg-white/22"
            >
              {toast.undoLabel || 'Rétablir'}
            </button>
          )}
        </div>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MonCahierApp />
    </ErrorBoundary>
  );
}
