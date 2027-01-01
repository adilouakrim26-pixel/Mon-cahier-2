import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit3,
  LayoutGrid,
  List,
  Pin,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson, Question, QuizDef } from '../types';
import {
  estimateLessonBytes,
  formatBytesCompact,
  type ActiveQuizDraft,
  type DailyReviewSuggestion,
  type LessonPageProgress,
  type RecentItem,
} from '../lib/studentState';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import { formatFriendlyFirestoreError } from '../lib/firebase';
import { deleteModuleById, renameModuleTitle } from '../lib/adminOps';
import { ActionPopoverMenu, type PopoverMenuItem } from './ActionPopoverMenu';
import { ConfirmDialog } from './ConfirmDialog';
import { RenameDialog } from './AdminQuickModals';
import { GlobalSearchBar, type SearchTarget } from './GlobalSearchBar';
import { getModuleTone, ModuleArtwork } from './ModuleArtwork';
import { MilestoneFlagIcon, TriSpinLoader, VerifyCheckIcon } from './MicroMotions';

interface ModulesViewProps {
  modules: CourseModule[];
  lessons: Lesson[];
  quizzes?: QuizDef[];
  questions?: Question[];
  uid?: string;
  completedLessonIds: Set<string>;
  lastLesson: Lesson | null;
  isLoading?: boolean;
  isOnline?: boolean;
  isAdmin?: boolean;
  lessonQuestionCounts: Map<string, number>;
  recentItems?: RecentItem[];
  activeQuizDraft?: ActiveQuizDraft | null;
  lessonPages?: Record<string, LessonPageProgress>;
  pinnedModuleIds?: string[];
  mistakeCount?: number;
  dailyReviews?: DailyReviewSuggestion[];
  moduleDownloadState?: {
    moduleId: string;
    done: number;
    total: number;
    failed: number;
    running: boolean;
  } | null;
  onSelectSearchTarget?: (target: SearchTarget) => void;
  onTogglePinModule?: (moduleId: string) => void;
  onResumeDraft?: () => void;
  onAbandonDraft?: () => void;
  onOpenMistakes?: () => void;
  onQuickReview?: () => void;
  onDismissReview?: (lessonId: string) => void;
  onDownloadModuleOffline?: (moduleId: string) => void;
  onCancelModuleDownload?: () => void;
  hasCustomModuleOrder: boolean;
  hasCustomLessonOrderForModule: (moduleId: string) => boolean;
  reorderHintSeen: boolean;
  onToggleLessonComplete: (lessonId: string, markDone: boolean) => Promise<void>;
  onCommitModuleOrder: (orderedIds: string[]) => void;
  onMoveModuleByStep: (orderedModules: CourseModule[], moduleId: string, action: 'top' | 'up' | 'down') => void;
  onResetModuleOrder: () => void;
  onResetLessonsOrderForModule: (moduleId: string) => void;
  onDismissReorderHint: () => void;
  onOpenModule: (moduleId: string) => void;
  onOpenLesson: (lesson: Lesson) => void;
  onPracticeModule: (moduleId: string) => void;
  onPracticeLesson: (lesson: Lesson) => void;
  onRefreshData?: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

export const ModulesView: React.FC<ModulesViewProps> = ({
  modules,
  lessons,
  quizzes = [],
  questions = [],
  uid = 'anon',
  completedLessonIds,
  lastLesson,
  isLoading = false,
  isOnline = true,
  isAdmin = false,
  lessonQuestionCounts,
  recentItems = [],
  activeQuizDraft = null,
  lessonPages = {},
  pinnedModuleIds = [],
  mistakeCount = 0,
  dailyReviews = [],
  moduleDownloadState = null,
  onSelectSearchTarget,
  onTogglePinModule,
  onResumeDraft,
  onAbandonDraft,
  onOpenMistakes,
  onQuickReview,
  onDismissReview,
  onDownloadModuleOffline,
  onCancelModuleDownload,
  hasCustomModuleOrder,
  hasCustomLessonOrderForModule,
  reorderHintSeen,
  onToggleLessonComplete,
  onCommitModuleOrder,
  onMoveModuleByStep,
  onResetModuleOrder,
  onResetLessonsOrderForModule,
  onDismissReorderHint,
  onOpenModule,
  onOpenLesson,
  onPracticeModule,
  onPracticeLesson,
  onRefreshData,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'cards' | 'list'>('cards');
  const [confirmAbandonDraft, setConfirmAbandonDraft] = useState(false);
  const [justToggledLessonId, setJustToggledLessonId] = useState<string | null>(null);
  const [justCompletedModuleId, setJustCompletedModuleId] = useState<string | null>(null);
  const prevModuleCompleteRef = useRef<Map<string, boolean> | null>(null);

  // Admin modal state (only triggered if isAdmin is true)
  const [moduleToRename, setModuleToRename] = useState<CourseModule | null>(null);
  const [moduleToDelete, setModuleToDelete] = useState<CourseModule | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);

  const lessonCounts = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    for (const lesson of lessons) {
      const prev = map.get(lesson.moduleId) || { total: 0, done: 0 };
      prev.total += 1;
      if (completedLessonIds.has(lesson.id)) prev.done += 1;
      map.set(lesson.moduleId, prev);
    }
    return map;
  }, [lessons, completedLessonIds]);

  // Detect real transition to 100% module completion (never replays when revisiting screen)
  useEffect(() => {
    const nextMap = new Map<string, boolean>();
    let newlyCompleted: string | null = null;
    for (const mod of modules) {
      const c = lessonCounts.get(mod.id);
      const isComplete = Boolean(c && c.total > 0 && c.done === c.total);
      nextMap.set(mod.id, isComplete);
      if (prevModuleCompleteRef.current !== null) {
        const wasComplete = prevModuleCompleteRef.current.get(mod.id) ?? false;
        if (!wasComplete && isComplete) {
          newlyCompleted = mod.id;
        }
      }
    }
    prevModuleCompleteRef.current = nextMap;
    if (newlyCompleted) {
      setJustCompletedModuleId(newlyCompleted);
      const t = window.setTimeout(() => setJustCompletedModuleId(null), 1100);
      return () => window.clearTimeout(t);
    }
  }, [modules, lessonCounts]);

  const totalCompleted = useMemo(
    () => lessons.filter((l) => completedLessonIds.has(l.id)).length,
    [lessons, completedLessonIds]
  );

  const overallPercent =
    lessons.length > 0 ? Math.round((totalCompleted / lessons.length) * 100) : 0;

  const trimmedQuery = query.trim().toLowerCase();
  const filterActive = Boolean(trimmedQuery);

  const pinnedSet = useMemo(() => new Set(pinnedModuleIds), [pinnedModuleIds]);

  const orderedWithPins = useMemo(() => {
    if (pinnedModuleIds.length === 0) return modules;
    const pinned = modules.filter((m) => pinnedSet.has(m.id));
    const rest = modules.filter((m) => !pinnedSet.has(m.id));
    return [...pinned, ...rest];
  }, [modules, pinnedModuleIds, pinnedSet]);

  const filteredModules = useMemo(() => {
    if (!trimmedQuery) return orderedWithPins;
    return orderedWithPins.filter((m) => {
      const haystack = [m.code, m.title, m.shortTitle, m.subtitle, ...m.keywords]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(trimmedQuery);
    });
  }, [orderedWithPins, trimmedQuery]);

  const matchedLessons = useMemo(() => {
    if (!trimmedQuery) return [];
    return lessons
      .filter((l) => {
        const haystack = [l.title, l.moduleTitle, l.fileName, ...l.keywords]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(trimmedQuery);
      })
      .slice(0, 8);
  }, [lessons, trimmedQuery]);

  // 400ms long-press drag reorder (strictly disabled during search or favorites filter)
  const {
    isDragging,
    draggingItem,
    floatingOverlayStyle,
    getItemProps,
    shouldSuppressClick,
  } = useLongPressReorder({
    items: filteredModules,
    disabled: filterActive,
    onCommitOrder: (orderedIds) => {
      onCommitModuleOrder(orderedIds);
    },
  });

  const handleAdminRenameModule = async (nextTitle: string) => {
    if (!moduleToRename || !isAdmin) return;
    setAdminBusy(true);
    try {
      await renameModuleTitle(moduleToRename.id, nextTitle);
      setModuleToRename(null);
      onNotify?.('Module renommé.');
      await onRefreshData?.();
    } catch (err) {
      onNotify?.(formatFriendlyFirestoreError(err));
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAdminDeleteModule = async () => {
    if (!moduleToDelete || !isAdmin) return;
    const target = moduleToDelete;
    setModuleToDelete(null);
    setAdminBusy(true);
    try {
      await deleteModuleById(target.id);
      onNotify?.(`Module « ${target.title} » supprimé.`);
      await onRefreshData?.();
    } catch (err) {
      onNotify?.(formatFriendlyFirestoreError(err));
    } finally {
      setAdminBusy(false);
    }
  };

  const buildModuleMenuItems = (mod: CourseModule, idx: number): PopoverMenuItem[] => {
    const modLessons = lessons.filter((l) => l.moduleId === mod.id);
    const resumeTarget =
      (lastLesson && lastLesson.moduleId === mod.id ? lastLesson : null) ||
      modLessons.find((l) => !completedLessonIds.has(l.id)) ||
      modLessons[0] ||
      null;
    const hasCustomLessons = hasCustomLessonOrderForModule(mod.id);

    const isPinned = pinnedSet.has(mod.id);
    const modApproxBytes = modLessons.reduce((sum, l) => sum + estimateLessonBytes(l), 0);

    const studentItems: PopoverMenuItem[] = [
      {
        id: 'continue',
        label: resumeTarget ? 'Continuer où je me suis arrêté' : 'Ouvrir le module',
        icon: BookOpen,
        onSelect: () => (resumeTarget ? onOpenLesson(resumeTarget) : onOpenModule(mod.id)),
      },
      {
        id: 'practice',
        label: 'Voir les exercices',
        icon: ClipboardCheck,
        onSelect: () => onPracticeModule(mod.id),
      },
    ];

    if (onTogglePinModule) {
      studentItems.push({
        id: 'pin',
        label: isPinned ? 'Retirer l’épingle' : 'Épingler en haut',
        icon: Pin,
        active: isPinned,
        onSelect: () => onTogglePinModule(mod.id),
      });
    }

    if (onDownloadModuleOffline && modLessons.length > 0) {
      studentItems.push({
        id: 'dl-mod',
        label: `Tout hors ligne (${modLessons.length} · ~${formatBytesCompact(modApproxBytes)})`,
        icon: Download,
        onSelect: () => onDownloadModuleOffline(mod.id),
      });
    }

    if (!filterActive && filteredModules.length > 1) {
      studentItems.push(
        {
          id: 'top',
          label: 'Placer en haut',
          icon: ArrowUpToLine,
          disabled: idx === 0,
          onSelect: () => onMoveModuleByStep(filteredModules, mod.id, 'top'),
        },
        {
          id: 'up',
          label: 'Déplacer vers le haut',
          icon: ArrowUp,
          disabled: idx === 0,
          onSelect: () => onMoveModuleByStep(filteredModules, mod.id, 'up'),
        },
        {
          id: 'down',
          label: 'Déplacer vers le bas',
          icon: ArrowDown,
          disabled: idx === filteredModules.length - 1,
          onSelect: () => onMoveModuleByStep(filteredModules, mod.id, 'down'),
        }
      );
    }

    if ((hasCustomLessons || hasCustomModuleOrder) && studentItems.length < 7) {
      studentItems.push({
        id: 'reset-order',
        label: hasCustomLessons
          ? 'Réinitialiser l’ordre des leçons'
          : 'Réinitialiser l’ordre',
        icon: RotateCcw,
        onSelect: () => {
          if (hasCustomLessons) {
            onResetLessonsOrderForModule(mod.id);
            onNotify?.(`Ordre des leçons réinitialisé pour ${mod.shortTitle || mod.title}.`);
          } else {
            onResetModuleOrder();
            onNotify?.('Ordre d’origine des modules rétabli.');
          }
        },
      });
    }

    const items: PopoverMenuItem[] = studentItems.slice(0, 7);

    // Role-gated Admin actions — completely absent from DOM for students
    if (isAdmin) {
      items.push(
        {
          id: 'admin-rename',
          label: 'Renommer le module',
          icon: Edit3,
          dividerBefore: true,
          onSelect: () => setModuleToRename(mod),
        },
        {
          id: 'admin-delete',
          label: 'Supprimer le module',
          icon: Trash2,
          destructive: true,
          dividerBefore: true,
          onSelect: () => setModuleToDelete(mod),
        }
      );
    }

    return items;
  };

  const handleLessonToggleFromMatch = async (lessonId: string, currentlyDone: boolean) => {
    setJustToggledLessonId(lessonId);
    window.setTimeout(() => {
      setJustToggledLessonId((prev) => (prev === lessonId ? null : prev));
    }, 900);
    await onToggleLessonComplete(lessonId, !currentlyDone);
  };

  const buildLessonMatchMenuItems = (lesson: Lesson): PopoverMenuItem[] => {
    const done = completedLessonIds.has(lesson.id);
    const qCount = lessonQuestionCounts.get(lesson.id) || 0;

    const items: PopoverMenuItem[] = [];
    if (qCount > 0) {
      items.push({
        id: 'practice',
        label: 'S’entraîner',
        icon: ClipboardCheck,
        onSelect: () => onPracticeLesson(lesson),
      });
    }
    items.push({
      id: 'complete',
      label: done ? 'Marquer comme non terminé' : 'Marquer comme terminé',
      icon: CheckCircle2,
      active: done,
      onSelect: () => void handleLessonToggleFromMatch(lesson.id, done),
    });
    return items.slice(0, 7);
  };

  // Never display 0 modules / empty messages while data is loading
  if (isLoading && modules.length === 0) {
    return (
      <div className="space-y-5 mc-animate-in">
        <div className="flex flex-col gap-2">
          <div className="mc-skeleton h-8 w-36 rounded-[10px]" />
          <div className="mc-skeleton h-4 w-48 rounded-[8px]" />
        </div>
        <div className="mc-card-hero flex items-center gap-3 px-5 py-6">
          <TriSpinLoader size={22} label="Chargement de vos cours" className="shrink-0 text-[var(--cours)]" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--ink)]">
              Chargement de vos cours…
            </p>
            <p className="text-xs text-[var(--muted)]">
              Préparation de vos modules et leçons enregistrés.
            </p>
          </div>
        </div>
        <div className="space-y-2.5">
          <div className="mc-skeleton h-20 rounded-[18px]" />
          <div className="mc-skeleton h-20 rounded-[18px]" />
          <div className="mc-skeleton h-20 rounded-[18px]" />
          <div className="mc-skeleton h-20 rounded-[18px]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 mc-animate-in">
      {/* Editorial Header: Condensed eyebrow + Serif title + compact search trigger + progress */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-condensed text-xs font-bold tracking-[0.14em] text-[var(--primary)] uppercase">
              Programme IPS1 · UM6SS
            </p>
            <h1 className="mt-0.5 font-editorial text-[29px] sm:text-[36px] font-bold leading-[1.08] text-[var(--ink)]">
              Cours &amp; Modules
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--muted)] tabular-nums">
              <span>{modules.length} modules</span>
              <span aria-hidden="true">·</span>
              <span>
                {totalCompleted}/{lessons.length} leçons lues ({overallPercent}%)
              </span>
            </div>
          </div>
          {onSelectSearchTarget && (
            <GlobalSearchBar
              modules={modules}
              lessons={lessons}
              quizzes={quizzes}
              questions={questions}
              lessonQuestionCounts={lessonQuestionCounts}
              recentItems={recentItems}
              uid={uid}
              onSelectTarget={onSelectSearchTarget}
            />
          )}
        </div>
      </header>

      {/* Single Priority-Based Dark Contrast Hero Stage (ONE state shown at a time) */}
      {!filterActive && (() => {
        const hasDraft = Boolean(activeQuizDraft && activeQuizDraft.session.questions.length > 0);
        const draftAnswered = activeQuizDraft
          ? activeQuizDraft.session.questions.filter(
              (q) =>
                (activeQuizDraft.answers[q.id]?.length || 0) > 0 ||
                activeQuizDraft.idkIds.includes(q.id)
            ).length
          : 0;
        const pageProg = lastLesson ? lessonPages[lastLesson.id] : undefined;
        const hasPartialPage = Boolean(
          lastLesson && pageProg && pageProg.page > 1 && pageProg.numPages > 1
        );
        const weakSuggestion = dailyReviews[0] || null;
        const firstLesson = lessons[0] || null;

        // Priority 1: Incomplete quiz draft
        if (hasDraft && activeQuizDraft) {
          return (
            <section className="mc-stage-dark relative overflow-hidden p-5 sm:p-6">
              <div className="pointer-events-none absolute -end-10 -top-12 h-40 w-40 rounded-full bg-[#B6833A]/18 blur-2xl" />
              <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-condensed text-[11px] font-bold tracking-[0.14em] text-[#E6BC73] uppercase">
                      Série en cours
                    </span>
                    <span dir="rtl" className="font-arabic text-xs font-semibold text-[#FAF5EC]/80">
                      · استأنف السلسلة
                    </span>
                  </div>
                  <h2 className="truncate font-editorial text-[21px] sm:text-[24px] font-bold leading-snug text-[#FAF5EC]">
                    {activeQuizDraft.session.title}
                  </h2>
                  <p className="text-xs font-medium text-[#FAF5EC]/75 tabular-nums">
                    {draftAnswered}/{activeQuizDraft.session.questions.length} questions répondues
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onResumeDraft?.()}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[14px] bg-[#FAF5EC] px-5 text-sm font-bold text-[#171214] shadow-sm transition hover:bg-white active:scale-[0.98]"
                  >
                    <span>Reprendre</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAbandonDraft(true)}
                    className="inline-flex min-h-[48px] items-center justify-center rounded-[14px] border border-[#FAF5EC]/25 bg-[#FAF5EC]/10 px-4 text-xs font-semibold text-[#FAF5EC] transition hover:bg-[#FAF5EC]/18 active:scale-[0.98]"
                  >
                    Abandonner
                  </button>
                </div>
              </div>
            </section>
          );
        }

        // Priority 2: Many mistakes (>= 5)
        if (onOpenMistakes && mistakeCount >= 5) {
          return (
            <section className="mc-stage-dark relative overflow-hidden p-5 sm:p-6">
              <div className="pointer-events-none absolute -end-10 -top-12 h-40 w-40 rounded-full bg-[#E04B65]/22 blur-2xl" />
              <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-condensed text-[11px] font-bold tracking-[0.14em] text-[#F7B2BE] uppercase">
                      Priorité révision
                    </span>
                    <span dir="rtl" className="font-arabic text-xs font-semibold text-[#F7B2BE]">
                      · عندك {mistakeCount} أخطاء خاصهم مراجعة
                    </span>
                  </div>
                  <h2 className="font-editorial text-[21px] sm:text-[24px] font-bold leading-snug text-[#FAF5EC]">
                    Revoir mes erreurs
                  </h2>
                  <p className="text-xs text-[#FAF5EC]/75">
                    Chaque question sort de la liste après 2 bonnes réponses consécutives.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenMistakes}
                  className="inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-[14px] bg-[#FAF5EC] px-5 text-sm font-bold text-[#9B1B30] shadow-sm transition hover:bg-white active:scale-[0.98] tabular-nums"
                >
                  <span>Réviser ({mistakeCount})</span>
                </button>
              </div>
            </section>
          );
        }

        // Priority 3: Partially read lesson (with page number)
        if (lastLesson && hasPartialPage && pageProg) {
          return (
            <section className="mc-stage-dark relative overflow-hidden p-5 sm:p-6">
              <div className="pointer-events-none absolute -end-10 -top-12 h-40 w-40 rounded-full bg-[#B6833A]/18 blur-2xl" />
              <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-condensed text-[11px] font-bold tracking-[0.14em] text-[#E6BC73] uppercase">
                      Reprendre la lecture
                    </span>
                    <span dir="rtl" className="font-arabic text-xs font-semibold text-[#FAF5EC]/80">
                      · أكمل من حيث توقفت
                    </span>
                  </div>
                  <h2 className="truncate font-editorial text-[21px] sm:text-[24px] font-bold leading-snug text-[#FAF5EC]">
                    {lastLesson.title}
                  </h2>
                  <p className="text-xs font-medium text-[#FAF5EC]/75 tabular-nums">
                    Page {pageProg.page} sur {pageProg.numPages}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenLesson(lastLesson)}
                  className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-[14px] bg-[#FAF5EC] px-5 text-sm font-bold text-[#171214] shadow-sm transition hover:bg-white active:scale-[0.98]"
                >
                  <BookOpen className="h-[18px] w-[18px]" strokeWidth={1.9} />
                  <span>Continuer</span>
                </button>
              </div>
            </section>
          );
        }

        // Priority 4: Weak / stale lesson suggestion
        if (weakSuggestion && onQuickReview) {
          return (
            <section className="mc-stage-dark relative overflow-hidden p-5 sm:p-6">
              <div className="pointer-events-none absolute -end-10 -top-12 h-40 w-40 rounded-full bg-[#B6833A]/18 blur-2xl" />
              <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-condensed text-[11px] font-bold tracking-[0.14em] text-[#E6BC73] uppercase">
                      Coup de rappel
                    </span>
                    <span dir="rtl" className="font-arabic text-xs font-semibold text-[#FAF5EC]/80">
                      · راجع أضعف دروسك
                    </span>
                  </div>
                  <h2 className="truncate font-editorial text-[21px] sm:text-[24px] font-bold leading-snug text-[#FAF5EC]">
                    {weakSuggestion.lesson.title}
                  </h2>
                  <p className="text-xs text-[#FAF5EC]/75">{weakSuggestion.reason}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onPracticeLesson(weakSuggestion.lesson)}
                  className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-[14px] bg-[#FAF5EC] px-5 text-sm font-bold text-[#171214] shadow-sm transition hover:bg-white active:scale-[0.98]"
                >
                  <span>Réviser</span>
                </button>
              </div>
            </section>
          );
        }

        // Priority 5: Module already started with remaining unread lessons
        const startedMod = orderedWithPins.find((m) => {
          const c = lessonCounts.get(m.id);
          return Boolean(c && c.done > 0 && c.done < c.total);
        });
        const nextInStartedMod = startedMod
          ? lessons.find((l) => l.moduleId === startedMod.id && !completedLessonIds.has(l.id)) || null
          : null;

        if (startedMod && nextInStartedMod) {
          const counts = lessonCounts.get(startedMod.id)!;
          return (
            <section className="mc-stage-dark relative overflow-hidden p-5 sm:p-6">
              <div className="pointer-events-none absolute -end-10 -top-12 h-40 w-40 rounded-full bg-[#B6833A]/18 blur-2xl" />
              <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-condensed text-[11px] font-bold tracking-[0.14em] text-[#E6BC73] uppercase">
                      Prochain cours
                    </span>
                    <span dir="rtl" className="font-arabic text-xs font-semibold text-[#FAF5EC]/80">
                      · كمّل الوحدة اللي بديتي
                    </span>
                  </div>
                  <h2 className="truncate font-editorial text-[21px] sm:text-[24px] font-bold leading-snug text-[#FAF5EC]">
                    {nextInStartedMod.title}
                  </h2>
                  <p className="text-xs font-medium text-[#FAF5EC]/75 tabular-nums">
                    {startedMod.shortTitle || startedMod.title} · {counts.done}/{counts.total} cours terminés
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenLesson(nextInStartedMod)}
                  className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-[14px] bg-[#FAF5EC] px-5 text-sm font-bold text-[#171214] shadow-sm transition hover:bg-white active:scale-[0.98]"
                >
                  <BookOpen className="h-[18px] w-[18px]" strokeWidth={1.9} />
                  <span>Continuer</span>
                </button>
              </div>
            </section>
          );
        }

        // Priority 6: Important next unread / brand-new student lesson
        const firstUnreadLesson =
          lessons.find((l) => !completedLessonIds.has(l.id) && (lessonQuestionCounts.get(l.id) || 0) > 0) ||
          firstLesson;

        if (totalCompleted === 0 && firstUnreadLesson) {
          return (
            <section className="mc-stage-dark relative overflow-hidden p-5 sm:p-6">
              <div className="pointer-events-none absolute -end-10 -top-12 h-40 w-40 rounded-full bg-[#B6833A]/18 blur-2xl" />
              <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-condensed text-[11px] font-bold tracking-[0.14em] text-[#E6BC73] uppercase">
                      Point de départ
                    </span>
                    <span dir="rtl" className="font-arabic text-xs font-semibold text-[#FAF5EC]/80">
                      · بدا بهاد الدرس المهم
                    </span>
                  </div>
                  <h2 className="truncate font-editorial text-[21px] sm:text-[24px] font-bold leading-snug text-[#FAF5EC]">
                    {firstUnreadLesson.title}
                  </h2>
                  <p className="text-xs text-[#FAF5EC]/75">
                    {firstUnreadLesson.moduleTitle || 'Premier cours du programme'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenLesson(firstUnreadLesson)}
                  className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-[14px] bg-[#FAF5EC] px-5 text-sm font-bold text-[#171214] shadow-sm transition hover:bg-white active:scale-[0.98]"
                >
                  <BookOpen className="h-[18px] w-[18px]" strokeWidth={1.9} />
                  <span>Commencer</span>
                </button>
              </div>
            </section>
          );
        }

        // Priority 7: Offline calm state or default resume last lesson
        if (!isOnline && !lastLesson) {
          return (
            <section className="mc-stage-dark p-5 sm:p-6">
              <p className="font-condensed text-xs font-bold tracking-[0.14em] text-[#E6BC73] uppercase">
                Mode hors ligne
              </p>
              <h2 className="mt-1 font-editorial text-[21px] font-bold text-[#FAF5EC]">
                Ouvrez vos cours enregistrés sur cet appareil
              </h2>
              <p className="mt-1 text-xs text-[#FAF5EC]/75">
                Les modules déjà téléchargés restent lisibles sans connexion.
              </p>
            </section>
          );
        }

        return lastLesson ? (
          <section className="mc-stage-dark relative overflow-hidden p-5 sm:p-6">
            <div className="pointer-events-none absolute -end-10 -top-12 h-40 w-40 rounded-full bg-[#B6833A]/18 blur-2xl" />
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-condensed text-[11px] font-bold tracking-[0.14em] text-[#E6BC73] uppercase">
                    Dernier cours ouvert
                  </span>
                  <span dir="rtl" className="font-arabic text-xs font-semibold text-[#FAF5EC]/80">
                    · أكمل من حيث توقفت
                  </span>
                </div>
                <h2 className="truncate font-editorial text-[21px] sm:text-[24px] font-bold leading-snug text-[#FAF5EC]">
                  {lastLesson.title}
                </h2>
                <p className="text-xs text-[#FAF5EC]/75">
                  {lastLesson.moduleTitle || 'Module IPS1'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenLesson(lastLesson)}
                className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-[14px] bg-[#FAF5EC] px-5 text-sm font-bold text-[#171214] shadow-sm transition hover:bg-white active:scale-[0.98]"
              >
                <BookOpen className="h-[18px] w-[18px]" strokeWidth={1.9} />
                <span>Continuer</span>
              </button>
            </div>
          </section>
        ) : null;
      })()}

      {/* Tactile Numbered Module Deck (01..0N — horizontal snap carousel) */}
      {!filterActive && filteredModules.length > 0 && (
        <section aria-label="Accès rapide par spécialité" className="space-y-2.5">
          <div className="flex items-baseline justify-between px-0.5">
            <div>
              <h2 className="font-condensed text-xs font-bold tracking-[0.14em] text-[var(--muted)] uppercase">
                Exploration tactile · Modules 01–{String(filteredModules.length).padStart(2, '0')}
              </h2>
            </div>
            <span className="text-[11px] font-medium text-[var(--subtle)]">
              Glisser →
            </span>
          </div>

          <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
            {filteredModules.map((mod, idx) => {
              const counts = lessonCounts.get(mod.id) || { total: 0, done: 0 };
              const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
              const tone = getModuleTone(mod.artworkKey, mod.code, mod.title);
              const chapterNum = String(idx + 1).padStart(2, '0');

              return (
                <article
                  key={`deck_${mod.id}`}
                  style={{
                    background: `linear-gradient(150deg, ${tone.deep} 0%, #161113 100%)`,
                  }}
                  className="relative flex w-[232px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-[22px] border border-white/10 p-4 text-[#FAF5EC] shadow-[var(--shadow-hero)] sm:w-[248px]"
                >
                  <div
                    className="pointer-events-none absolute -end-8 -top-8 h-28 w-28 rounded-full opacity-35 blur-xl"
                    style={{ backgroundColor: tone.accent }}
                    aria-hidden="true"
                  />

                  <div className="relative space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-condensed text-[34px] font-extrabold leading-none tracking-tight text-[#FAF5EC]/92 tabular-nums">
                        {chapterNum}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {pinnedSet.has(mod.id) && (
                          <Pin className="h-3.5 w-3.5 text-[#E6BC73]" strokeWidth={2} />
                        )}
                        <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 font-mono-num text-[10px] font-bold tracking-wider text-[#FAF5EC]/90 uppercase">
                          {mod.code || `M${chapterNum}`}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <h3 className="line-clamp-2 font-editorial text-[16px] font-bold leading-snug text-[#FAF5EC]">
                        {mod.shortTitle || mod.title}
                      </h3>
                      <p className="text-[11px] font-medium text-[#FAF5EC]/70 tabular-nums">
                        {counts.done}/{counts.total} cours · {pct}% lu
                      </p>
                    </div>

                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/12">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(pct, counts.total > 0 ? 4 : 0)}%`,
                          backgroundColor: pct === 100 ? '#4ADE80' : '#E6BC73',
                        }}
                      />
                    </div>
                  </div>

                  <div className="relative mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenModule(mod.id)}
                      className="flex min-h-[40px] flex-1 items-center justify-center rounded-[11px] bg-[#FAF5EC] px-3 text-xs font-bold text-[#171214] transition hover:bg-white active:scale-[0.97]"
                    >
                      Ouvrir
                    </button>
                    <button
                      type="button"
                      onClick={() => onPracticeModule(mod.id)}
                      aria-label={`QCM pour ${mod.title}`}
                      className="flex min-h-[40px] items-center justify-center rounded-[11px] border border-white/20 bg-white/10 px-3 text-xs font-semibold text-[#FAF5EC] transition hover:bg-white/18 active:scale-[0.97]"
                    >
                      QCM
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Fallback local filter input only when GlobalSearchBar isn't passed */}
      {!onSelectSearchTarget && (
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Chercher un module ou un cours…"
            aria-label="Chercher un module ou un cours"
            className="min-h-[46px] w-full rounded-[14px] border border-[var(--outline)] bg-[var(--surface)] pe-10 ps-10 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] outline-none transition-colors focus:border-[var(--accent)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Effacer la recherche"
              className="absolute top-1/2 end-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-variant)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" strokeWidth={1.8} />
            </button>
          )}
        </div>
      )}

      {/* Active Module Offline Batch Download Progress (only visible while active/failed) */}
      {moduleDownloadState && (
        <div className="mc-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-[var(--ink)] tabular-nums">
              {moduleDownloadState.running
                ? `Téléchargement hors ligne : ${moduleDownloadState.done}/${moduleDownloadState.total}`
                : moduleDownloadState.failed > 0
                ? `${moduleDownloadState.failed} cours non téléchargé(s) — réessayer`
                : `Module prêt hors ligne (${moduleDownloadState.done}/${moduleDownloadState.total})`}
            </p>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
              <div
                className="h-full rounded-full bg-[var(--cours)] transition-all duration-200"
                style={{
                  width: `${
                    moduleDownloadState.total > 0
                      ? Math.round((moduleDownloadState.done / moduleDownloadState.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
          {moduleDownloadState.running && onCancelModuleDownload ? (
            <button
              type="button"
              onClick={onCancelModuleDownload}
              className="mc-btn-secondary min-h-[36px] px-3 text-xs"
            >
              Annuler
            </button>
          ) : moduleDownloadState.failed > 0 && onDownloadModuleOffline ? (
            <button
              type="button"
              onClick={() => onDownloadModuleOffline(moduleDownloadState.moduleId)}
              className="mc-btn-secondary min-h-[36px] px-3 text-xs text-[var(--cours)]"
            >
              Réessayer
            </button>
          ) : null}
        </div>
      )}

      {/* Subtle Secondary Links (compact single row, never competing with hero card) */}
      {!filterActive && (onQuickReview || (onOpenMistakes && mistakeCount > 0 && mistakeCount < 5)) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
          {onQuickReview && (
            <button
              type="button"
              onClick={onQuickReview}
              className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-[var(--cours)] transition hover:underline active:scale-[0.98]"
            >
              <Sparkles className="h-4 w-4" strokeWidth={1.8} />
              <span>Réviser maintenant</span>
            </button>
          )}
          {onOpenMistakes && mistakeCount > 0 && mistakeCount < 5 && (
            <button
              type="button"
              onClick={onOpenMistakes}
              className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-[var(--mistake)] transition hover:underline active:scale-[0.98] tabular-nums"
            >
              <span>Mes erreurs ({mistakeCount})</span>
            </button>
          )}
        </div>
      )}

      {/* Today's Review — quiet hairline list (max 3 lessons, dismissible) */}
      {!filterActive && dailyReviews.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold text-[var(--muted)]">
            À réviser aujourd’hui
          </h2>
          <div className="divide-y divide-[var(--outline)] border-y border-[var(--outline)]">
            {dailyReviews.slice(0, 3).map((rec) => {
              const target = rec.lesson;
              return (
                <div
                  key={target.id}
                  className="flex min-h-[48px] items-center justify-between gap-3 py-2"
                >
                  <button
                    type="button"
                    onClick={() => onPracticeLesson(target)}
                    className="min-w-0 flex-1 text-start transition hover:opacity-80"
                  >
                    <p className="truncate text-[13.5px] font-medium text-[var(--ink)]">
                      {target.title}
                    </p>
                    <p className="text-[11.5px] text-[var(--muted)]">{rec.reason}</p>
                  </button>
                  {onDismissReview && (
                    <button
                      type="button"
                      onClick={() => onDismissReview(target.id)}
                      aria-label="Masquer pour aujourd’hui"
                      title="Pas aujourd’hui"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-variant)] hover:text-[var(--ink)]"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.8} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* First-time discreet gesture hint */}
      {!reorderHintSeen && !filterActive && filteredModules.length > 1 && (
        <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
          <span>Astuce : appui long sur un chapitre pour changer l’ordre.</span>
          <button
            type="button"
            onClick={onDismissReorderHint}
            aria-label="Fermer l’astuce"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--surface-variant)]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.8} />
          </button>
        </div>
      )}

      {/* Direct Lesson Matches while searching */}
      {trimmedQuery && matchedLessons.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold text-[var(--muted)]">
            Cours correspondants ({matchedLessons.length})
          </h2>
          <div className="divide-y divide-[var(--outline)] border-y border-[var(--outline)]">
            {matchedLessons.map((lesson) => {
              const isDone = completedLessonIds.has(lesson.id);
              return (
                <div
                  key={lesson.id}
                  className="flex min-h-[54px] items-center gap-2 py-2"
                >
                  <button
                    type="button"
                    onClick={() => onOpenLesson(lesson)}
                    className="min-w-0 flex-1 text-start"
                  >
                    <div className="flex items-center gap-2">
                      {isDone && (
                        <VerifyCheckIcon
                          size={16}
                          done
                          animate={justToggledLessonId === lesson.id}
                        />
                      )}
                      <p className="truncate text-sm font-medium text-[var(--ink)]">
                        {lesson.title}
                      </p>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
                      {lesson.moduleTitle || 'Module'}
                    </p>
                  </button>
                  <ActionPopoverMenu
                    menuId={`home_lesson_${lesson.id}`}
                    ariaLabel={`Actions pour ${lesson.title}`}
                    items={buildLessonMatchMenuItems(lesson)}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Modules Notebook Index — numbered 01, 02, 03 with colored side ribbon & hairline dividers */}
      {filteredModules.length === 0 && matchedLessons.length === 0 ? (
        <div className="mc-card p-8 text-center sm:p-10">
          <BookOpen className="mx-auto h-7 w-7 text-[var(--muted)]" strokeWidth={1.6} />
          <p className="mt-3 text-base font-semibold text-[var(--ink)]">
            {modules.length === 0
              ? 'Aucun cours disponible pour le moment.'
              : 'Aucun résultat trouvé'}
          </p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {modules.length === 0
              ? isOnline
                ? 'Connectez-vous à Internet, puis touchez Synchroniser.'
                : 'Vous êtes hors ligne et aucun cours n’est encore enregistré.'
              : 'Essayez avec un autre mot-clé.'}
          </p>
          {modules.length === 0 && onRefreshData && (
            <button
              type="button"
              onClick={() => void onRefreshData()}
              className="mc-btn-primary mt-4 min-h-[44px] text-sm"
            >
              Synchroniser
            </button>
          )}
        </div>
      ) : filteredModules.length > 0 ? (
        <section aria-label="Liste des modules" className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h2 className="font-condensed text-xs font-bold tracking-[0.14em] text-[var(--muted)] uppercase">
              Modules du programme
            </h2>

            <div
              role="group"
              aria-label="Affichage des modules"
              className="inline-flex items-center rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                aria-pressed={viewMode === 'cards'}
                className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-[9px] px-2.5 text-xs font-semibold transition ${
                  viewMode === 'cards'
                    ? 'bg-[var(--primary)] text-white shadow-xs dark:text-[#140F11]'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.9} />
                <span>Cartes</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-pressed={viewMode === 'list'}
                className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-[9px] px-2.5 text-xs font-semibold transition ${
                  viewMode === 'list'
                    ? 'bg-[var(--primary)] text-white shadow-xs dark:text-[#140F11]'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <List className="h-3.5 w-3.5" strokeWidth={1.9} />
                <span>Liste</span>
              </button>
            </div>
          </div>

          {viewMode === 'cards' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredModules.map((mod, idx) => {
                const counts = lessonCounts.get(mod.id) || { total: 0, done: 0 };
                const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
                const isModuleComplete = counts.total > 0 && counts.done === counts.total;
                const animateMilestone = justCompletedModuleId === mod.id;
                const dragProps = getItemProps(mod.id, idx);
                const chapterNum = String(idx + 1).padStart(2, '0');
                const tone = getModuleTone(mod.artworkKey, mod.code, mod.title);

                return (
                  <div
                    key={mod.id}
                    ref={dragProps.ref}
                    onPointerDown={dragProps.onPointerDown}
                    onContextMenu={dragProps.onContextMenu}
                    style={dragProps.style}
                    className={
                      dragProps.isDraggedItem
                        ? 'flex min-h-[164px] items-center justify-center rounded-[20px] border border-dashed border-[var(--primary)]/50 bg-[var(--primary-soft)]/50'
                        : 'flex flex-col justify-between rounded-[20px] border border-[var(--outline)] bg-[var(--surface)] p-4 select-none transition-colors hover:border-[var(--primary)]/55'
                    }
                  >
                    {!dragProps.isDraggedItem && (
                      <>
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <ModuleArtwork
                                artworkKey={mod.artworkKey}
                                code={mod.code}
                                title={mod.title}
                                size="md"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    style={{ color: tone.accent }}
                                    className="font-condensed text-[15px] font-extrabold leading-none tabular-nums"
                                  >
                                    {chapterNum}
                                  </span>
                                  {mod.code && (
                                    <span className="font-mono-num text-[11px] font-bold text-[var(--muted)] uppercase">
                                      · {mod.code}
                                    </span>
                                  )}
                                  {pinnedSet.has(mod.id) && (
                                    <Pin
                                      className="h-3.5 w-3.5 shrink-0 text-[var(--gold)]"
                                      strokeWidth={1.9}
                                      aria-label="Épinglé"
                                    />
                                  )}
                                </div>
                                <p className="mt-0.5 text-[11.5px] text-[var(--muted)] tabular-nums">
                                  {counts.total} cours ·{' '}
                                  {isModuleComplete ? (
                                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--success)]">
                                      <MilestoneFlagIcon size={12} animate={animateMilestone} />
                                      <span>Terminé</span>
                                    </span>
                                  ) : pct === 0 ? (
                                    'À commencer'
                                  ) : (
                                    `${counts.done}/${counts.total} (${pct}%)`
                                  )}
                                </p>
                              </div>
                            </div>

                            <div data-no-drag="true" className="shrink-0">
                              <ActionPopoverMenu
                                menuId={`mod_${mod.id}`}
                                ariaLabel={`Actions pour ${mod.title}`}
                                items={buildModuleMenuItems(mod, idx)}
                              />
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              if (shouldSuppressClick()) return;
                              onOpenModule(mod.id);
                            }}
                            className="mt-3 block w-full text-start"
                          >
                            <h3 className="line-clamp-2 text-[15.5px] font-bold leading-snug text-[var(--ink)] transition-colors hover:text-[var(--primary)]">
                              {mod.title}
                            </h3>
                          </button>

                          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: isModuleComplete ? 'var(--success)' : tone.accent,
                              }}
                            />
                          </div>
                        </div>

                        <div data-no-drag="true" className="mt-3.5 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (shouldSuppressClick()) return;
                              onOpenModule(mod.id);
                            }}
                            style={{ backgroundColor: tone.soft, color: tone.accent }}
                            className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[12px] px-3 text-xs font-bold transition hover:opacity-90 active:scale-[0.98]"
                          >
                            <BookOpen className="h-3.5 w-3.5" strokeWidth={2} />
                            <span>Ouvrir</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onPracticeModule(mod.id)}
                            aria-label={`Exercices pour ${mod.title}`}
                            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--primary)]/50 active:scale-[0.98]"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5 text-[var(--exercices)]" strokeWidth={1.9} />
                            <span>QCM</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)] divide-y divide-[var(--outline)]">
              {filteredModules.map((mod, idx) => {
                const counts = lessonCounts.get(mod.id) || { total: 0, done: 0 };
                const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
                const isModuleComplete = counts.total > 0 && counts.done === counts.total;
                const animateMilestone = justCompletedModuleId === mod.id;
                const dragProps = getItemProps(mod.id, idx);
                const chapterNum = String(idx + 1).padStart(2, '0');
                const tone = getModuleTone(mod.artworkKey, mod.code, mod.title);

                return (
                  <div
                    key={mod.id}
                    ref={dragProps.ref}
                    onPointerDown={dragProps.onPointerDown}
                    onContextMenu={dragProps.onContextMenu}
                    style={dragProps.style}
                    className={
                      dragProps.isDraggedItem
                        ? 'flex min-h-[78px] items-center justify-center border border-dashed border-[var(--primary)]/50 bg-[var(--primary-soft)]/50'
                        : 'relative flex items-center gap-3 px-4 py-3.5 select-none transition-colors hover:bg-[var(--surface-warm)] sm:px-5'
                    }
                  >
                    {!dragProps.isDraggedItem && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (shouldSuppressClick()) return;
                            onOpenModule(mod.id);
                          }}
                          className="flex min-w-0 flex-1 items-start gap-3.5 text-start transition-transform active:scale-[0.99]"
                        >
                          <span
                            style={{ color: tone.accent }}
                            className="mt-0.5 w-7 shrink-0 font-condensed text-[16px] font-extrabold tabular-nums"
                          >
                            {chapterNum}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {pinnedSet.has(mod.id) && (
                                <Pin
                                  className="h-3.5 w-3.5 shrink-0 text-[var(--gold)]"
                                  strokeWidth={1.8}
                                  aria-label="Épinglé"
                                />
                              )}
                              <h3 className="truncate text-[15px] font-semibold leading-snug text-[var(--ink)]">
                                {mod.title}
                              </h3>
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--muted)] tabular-nums">
                              <span>{counts.total} cours</span>
                              <span aria-hidden="true">·</span>
                              {isModuleComplete ? (
                                <span className="inline-flex items-center gap-1 font-medium text-[var(--success)]">
                                  <MilestoneFlagIcon size={13} animate={animateMilestone} />
                                  <span>Terminé</span>
                                </span>
                              ) : pct === 0 ? (
                                <span>À commencer</span>
                              ) : (
                                <span>{counts.done}/{counts.total} lus ({pct}%)</span>
                              )}
                            </div>

                            {counts.total > 0 && pct > 0 && (
                              <div className="mt-2 h-[3px] w-full max-w-[320px] overflow-hidden rounded-full bg-[var(--surface-variant)]">
                                <div
                                  className="h-full rounded-full transition-all duration-260"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundColor: isModuleComplete
                                      ? 'var(--success)'
                                      : tone.accent,
                                  }}
                                />
                              </div>
                            )}
                          </div>
                        </button>

                        <div
                          data-no-drag="true"
                          className="flex shrink-0 items-center gap-1"
                        >
                          <button
                            type="button"
                            onClick={() => onPracticeModule(mod.id)}
                            aria-label={`Exercices pour ${mod.title}`}
                            title="Exercices de ce module"
                            className="hidden sm:inline-flex min-h-[38px] items-center gap-1.5 rounded-[12px] px-2.5 text-xs font-medium text-[var(--primary)] transition hover:bg-[var(--primary-soft)] active:scale-95"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" strokeWidth={1.8} />
                            <span>Exercices</span>
                          </button>
                          <ActionPopoverMenu
                            menuId={`mod_${mod.id}`}
                            ariaLabel={`Actions pour ${mod.title}`}
                            items={buildModuleMenuItems(mod, idx)}
                          />
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* Floating Elevated Level-2 Card Following Pointer During Drag */}
      {isDragging &&
        draggingItem &&
        floatingOverlayStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={floatingOverlayStyle}
            className="elevation-2 flex items-center gap-3.5 rounded-[22px] p-3.5 pe-12"
          >
            <ModuleArtwork
              artworkKey={draggingItem.artworkKey}
              code={draggingItem.code}
              title={draggingItem.title}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <p className="font-mono-num text-[11.5px] font-bold text-[var(--primary)]">
                {draggingItem.code}
              </p>
              <p className="mt-0.5 truncate font-display text-[15px] font-bold text-[var(--ink)]">
                {draggingItem.title}
              </p>
            </div>
          </div>,
          document.body
        )}

      {/* Admin-Only Rename & Destructive Confirmation Modals */}
      {isAdmin && (
        <>
          <RenameDialog
            open={Boolean(moduleToRename)}
            title="Renommer le module"
            label="Nouveau titre du module"
            initialValue={moduleToRename?.title || ''}
            busy={adminBusy}
            onCancel={() => setModuleToRename(null)}
            onSave={(nextTitle) => void handleAdminRenameModule(nextTitle)}
          />

          <ConfirmDialog
            open={Boolean(moduleToDelete)}
            title="Supprimer ce module ?"
            subject={moduleToDelete?.title}
            consequence={
              moduleToDelete
                ? `sera supprimé définitivement (${
                    lessonCounts.get(moduleToDelete.id)?.total || 0
                  } cours liés ne seront plus regroupés sous ce module).`
                : ''
            }
            safeLabel="Annuler"
            confirmLabel="Supprimer le module"
            intent="destructive"
            busy={adminBusy}
            onCancel={() => setModuleToDelete(null)}
            onConfirm={() => void handleAdminDeleteModule()}
          />
        </>
      )}
      {/* Confirm Abandon Quiz Draft */}
      <ConfirmDialog
        open={confirmAbandonDraft}
        title="Abandonner la série en cours ?"
        description={
          <p>
            Votre progression non soumise pour{' '}
            <strong className="font-semibold text-[var(--ink)]">
              « {activeQuizDraft?.session.title || ''} »
            </strong>{' '}
            sera effacée.
          </p>
        }
        safeLabel="Conserver"
        confirmLabel="Abandonner la série"
        intent="destructive"
        onCancel={() => setConfirmAbandonDraft(false)}
        onConfirm={() => {
          setConfirmAbandonDraft(false);
          onAbandonDraft?.();
        }}
      />
    </div>
  );
};
