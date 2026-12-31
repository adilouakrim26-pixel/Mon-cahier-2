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
  fetchStudentCount,
  fetchUserAttempts,
  saveAttemptAndProgress,
  toggleLessonCompletion,
} from './lib/firestoreData';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useOnlineStatus } from './hooks/useOnlineStatus';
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
import { PolycopsView } from './components/PolycopsView';
import { QcmHubView } from './components/QcmHubView';
import { QuizPlayer } from './components/QuizPlayer';
import { AdminView } from './components/AdminView';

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

  // Study data
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [quizzes, setQuizzes] = useState<QuizDef[]>([]);
  const [exams, setExams] = useState<ExamDef[]>([]);
  const [syncConfig, setSyncConfig] = useState<AppConfigSync | null>(null);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [studentCount, setStudentCount] = useState<number | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Navigation & overlays
  const [activeTab, setActiveTab] = useState<NavTab>('modules');
  const [polycopModuleId, setPolycopModuleId] = useState<string>('all');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderLessonId, setBuilderLessonId] = useState<string | undefined>(undefined);
  const [builderModuleId, setBuilderModuleId] = useState<string | undefined>(undefined);
  const [activeSession, setActiveSession] = useState<ActiveQuizSession | null>(null);

  const adminAccess = useMemo(() => isAdminUser(user), [user]);

  const completedLessonIds = useMemo(
    () => new Set(profile?.completedLessonIds || []),
    [profile?.completedLessonIds]
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Sync dark mode class, theme-color, and iOS status bar style cleanly
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', darkMode);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', darkMode ? '#07120E' : '#F3EEE2');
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
    }, 380);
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
            setModules([]);
            setLessons([]);
            setQuestions([]);
            setQuizzes([]);
            setExams([]);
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

  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const loadStudyData = useCallback(
    async (currentUser: User, isManualSync = false) => {
      if (isManualSync) setSyncing(true);
      else setDataLoading(true);
      setLoadErrors([]);

      try {
        const publicData = await fetchAllPublicData();
        setModules(publicData.modules);
        setLessons(publicData.lessons);
        setQuizzes(publicData.quizzes);
        setExams(publicData.exams);
        setQuestions(publicData.questions);
        setSyncConfig(publicData.syncConfig);

        if (publicData.errors.length > 0) {
          setLoadErrors(publicData.errors);
        }

        // Load profile, attempts & admin student count independently so failures never block lessons
        const [profileRes, attemptsRes, countRes] = await Promise.allSettled([
          ensureUserProfile(currentUser),
          fetchUserAttempts(currentUser.uid),
          isAdminUser(currentUser) ? fetchStudentCount() : Promise.resolve(null),
        ]);

        if (profileRes.status === 'fulfilled') setProfile(profileRes.value);
        if (attemptsRes.status === 'fulfilled') setAttempts(attemptsRes.value);
        if (countRes.status === 'fulfilled') setStudentCount(countRes.value);

        if (isManualSync) {
          showToast(
            publicData.errors.length > 0
              ? 'Synchronisation partielle — certaines collections ont échoué.'
              : 'Données synchronisées avec succès.'
          );
        }
      } catch (err) {
        showToast(formatFriendlyFirestoreError(err));
      } finally {
        setDataLoading(false);
        setSyncing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!authReady || !user) return;
    void loadStudyData(user, false);
  }, [authReady, user, loadStudyData]);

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
    await signOut(auth);
    setActiveTab('modules');
    setActiveSession(null);
    setBuilderOpen(false);
  };

  const handleOpenModule = (moduleId: string) => {
    setPolycopModuleId(moduleId);
    setActiveTab('polycops');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleLessonComplete = async (lessonId: string, markDone: boolean) => {
    if (!user || !profile) return;
    setProfile((prev) => {
      if (!prev) return prev;
      const set = new Set(prev.completedLessonIds);
      if (markDone) set.add(lessonId);
      else set.delete(lessonId);
      return { ...prev, completedLessonIds: Array.from(set) };
    });

    try {
      await toggleLessonCompletion(user.uid, lessonId, markDone);
      showToast(markDone ? 'Leçon marquée comme lue.' : 'Leçon retirée des terminées.');
    } catch (err) {
      showToast(formatFriendlyFirestoreError(err));
      setProfile((prev) => {
        if (!prev) return prev;
        const set = new Set(prev.completedLessonIds);
        if (markDone) set.delete(lessonId);
        else set.add(lessonId);
        return { ...prev, completedLessonIds: Array.from(set) };
      });
    }
  };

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
    setAttempts((prev) => [saved, ...prev]);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg)]">
        <div className="flex flex-col items-center gap-4">
          <img src="/icon.svg" alt="Mon Cahier" className="h-14 w-14 rounded-2xl shadow-md" />
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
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
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        isAdmin={adminAccess}
        isOnline={isOnline}
        syncing={syncing}
        onSync={() => void loadStudyData(user, true)}
        onOpenSettings={() => setSettingsOpen(true)}
        profile={profile}
        photoURL={user.photoURL}
        pwa={pwa}
      >
        {loadErrors.length > 0 && (
          <div
            role="alert"
            className="mb-4 flex flex-col gap-2 rounded-2xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger)] sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="font-bold">Erreur de lecture Firestore</p>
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

        {dataLoading && modules.length === 0 ? (
          <div className="space-y-4">
            <div className="h-44 animate-pulse rounded-[28px] bg-[var(--surface-variant)]" />
            <div className="h-24 animate-pulse rounded-[24px] bg-[var(--surface)]" />
            <div className="h-24 animate-pulse rounded-[24px] bg-[var(--surface)]" />
            <div className="h-24 animate-pulse rounded-[24px] bg-[var(--surface)]" />
          </div>
        ) : activeTab === 'modules' ? (
          <ModulesView
            modules={modules}
            lessons={lessons}
            completedLessonIds={completedLessonIds}
            onOpenModule={handleOpenModule}
          />
        ) : activeTab === 'polycops' ? (
          <PolycopsView
            modules={modules}
            lessons={lessons}
            completedLessonIds={completedLessonIds}
            selectedModuleId={polycopModuleId}
            onChangeModuleId={setPolycopModuleId}
            onToggleComplete={handleToggleLessonComplete}
            onPracticeLesson={handlePracticeLesson}
          />
        ) : activeTab === 'qcm' ? (
          <QcmHubView
            modules={modules}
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
        ) : activeTab === 'admin' && adminAccess ? (
          <AdminView
            adminEmail={user.email || ''}
            modules={modules}
            lessons={lessons}
            questions={questions}
            quizzes={quizzes}
            exams={exams}
            studentCount={studentCount}
            questionsVersion={syncConfig?.questionsVersion}
            onImportSuccess={() => loadStudyData(user, false)}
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
        isAdmin={adminAccess}
        completedCount={completedLessonIds.size}
        totalLessons={lessons.length}
        attemptCount={attempts.length}
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        showArabicTips={showArabicTips}
        onToggleArabicTips={() => setShowArabicTips((prev) => !prev)}
        largeText={largeText}
        onToggleLargeText={() => setLargeText((prev) => !prev)}
        motionEnabled={motionEnabled}
        onToggleMotion={() => setMotionEnabled((prev) => !prev)}
        syncing={syncing}
        onSync={() => void loadStudyData(user, true)}
        onSignOut={() => void handleSignOut()}
        pwa={pwa}
      />

      {toast && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-2xl border border-[#D4AF6A]/45 bg-[#063226] px-5 py-3 text-sm font-medium text-[#FFFEFA] shadow-xl sm:bottom-6"
        >
          {toast}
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
