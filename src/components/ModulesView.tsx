import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  Download,
  Edit3,
  Pin,
  RotateCcw,
  Search,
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
import {
  buildSmartLessonDisplayMap,
  formatLessonDisplayTitle,
  getLessonTopicVisual,
  getModuleAbbreviation,
  getModuleSemester,
} from '../lib/moduleMeta';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import { useBackHandler } from '../hooks/useBackHandler';
import { useLanguage } from '../hooks/useLanguage';
import { formatFriendlyFirestoreError } from '../lib/firebase';
import { deleteModuleById, renameModuleTitle } from '../lib/adminOps';
import { ActionPopoverMenu, type PopoverMenuItem } from './ActionPopoverMenu';
import { ConfirmDialog } from './ConfirmDialog';
import { RenameDialog } from './AdminQuickModals';
import type { SearchTarget } from './GlobalSearchBar';
import { getModuleTone, ModuleArtwork } from './ModuleArtwork';
import { MilestoneFlagIcon, TriSpinLoader } from './MicroMotions';

interface ModulesViewProps {
  modules: CourseModule[];
  lessons: Lesson[];
  quizzes?: QuizDef[];
  questions?: Question[];
  uid?: string;
  studentName?: string;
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
  onMoveModuleByStep: (
    orderedModules: CourseModule[],
    moduleId: string,
    action: 'top' | 'up' | 'down'
  ) => void;
  onResetModuleOrder: () => void;
  onResetLessonsOrderForModule: (moduleId: string) => void;
  onDismissReorderHint: () => void;
  onOpenModule: (moduleId: string) => void;
  onOpenLesson: (lesson: Lesson) => void;
  onPracticeModule: (moduleId: string) => void;
  onPracticeLesson: (lesson: Lesson) => void;
  onOpenQuickQuiz?: (lesson: Lesson) => void;
  onRefreshData?: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

function isAnatomyModule(mod: CourseModule): boolean {
  return getModuleAbbreviation(mod) === 'ANATOMIE';
}

/**
 * Clean, balanced Bento layout:
 * ONLY ANATOMIE spans full width (hero tile at top) while all remaining modules
 * sit cleanly side-by-side 2-by-2 with zero uneven breaks.
 */
function getBentoSpanClass(mod: CourseModule, total: number, isPinned: boolean): string {
  if (total === 1 || isPinned || isAnatomyModule(mod)) {
    return 'col-span-2 sm:col-span-2 lg:col-span-2';
  }
  return 'col-span-1 sm:col-span-1 lg:col-span-1';
}

export const ModulesView: React.FC<ModulesViewProps> = ({
  modules,
  lessons,
  completedLessonIds,
  lastLesson,
  isLoading = false,
  isOnline = true,
  isAdmin = false,
  studentName,
  pinnedModuleIds = [],
  moduleDownloadState = null,
  onTogglePinModule,
  onDownloadModuleOffline,
  onCancelModuleDownload,
  hasCustomModuleOrder,
  hasCustomLessonOrderForModule,
  reorderHintSeen,
  onCommitModuleOrder,
  onMoveModuleByStep,
  onResetModuleOrder,
  onResetLessonsOrderForModule,
  onDismissReorderHint,
  onOpenModule,
  onOpenLesson,
  onPracticeModule,
  onPracticeLesson,
  onOpenQuickQuiz,
  onRefreshData,
  onNotify,
}) => {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewportH, setViewportH] = useState<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [semester, setSemester] = useState<'S1' | 'S2'>('S1');
  const [justCompletedModuleId, setJustCompletedModuleId] = useState<string | null>(null);
  const prevModuleCompleteRef = useRef<Map<string, boolean> | null>(null);

  const [moduleToRename, setModuleToRename] = useState<CourseModule | null>(null);
  const [moduleToDelete, setModuleToDelete] = useState<CourseModule | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);

  const firstName = useMemo(() => {
    const clean = (studentName || '').trim();
    if (!clean) return t.defaultStudentName;
    return clean.split(/\s+/)[0] || clean;
  }, [studentName, t.defaultStudentName]);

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

  useEffect(() => {
    const nextMap = new Map<string, boolean>();
    let newlyCompleted: string | null = null;
    for (const mod of modules) {
      const c = lessonCounts.get(mod.id);
      const isComplete = Boolean(c && c.total > 0 && c.done === c.total);
      nextMap.set(mod.id, isComplete);
      if (prevModuleCompleteRef.current !== null) {
        const wasComplete = prevModuleCompleteRef.current.get(mod.id) ?? false;
        if (!wasComplete && isComplete) newlyCompleted = mod.id;
      }
    }
    prevModuleCompleteRef.current = nextMap;
    if (newlyCompleted) {
      setJustCompletedModuleId(newlyCompleted);
      const timer = window.setTimeout(() => setJustCompletedModuleId(null), 1100);
      return () => window.clearTimeout(timer);
    }
  }, [modules, lessonCounts]);

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery('');
  };

  useBackHandler(searchOpen, 'modules_spotlight_search', closeSearch);

  // Track visual viewport height so search results stay cleanly above the mobile keyboard
  useEffect(() => {
    if (!searchOpen) {
      setViewportH(null);
      return;
    }
    const updateVh = () => {
      const vv = window.visualViewport;
      setViewportH(vv ? Math.round(vv.height) : window.innerHeight);
    };
    updateVh();
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 40);
    window.visualViewport?.addEventListener('resize', updateVh);
    window.addEventListener('resize', updateVh);
    return () => {
      window.clearTimeout(timer);
      window.visualViewport?.removeEventListener('resize', updateVh);
      window.removeEventListener('resize', updateVh);
    };
  }, [searchOpen]);

  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const normalizedQuery = norm(query);
  const filterActive = false;
  const pinnedSet = useMemo(() => new Set(pinnedModuleIds), [pinnedModuleIds]);

  const moduleById = useMemo(() => {
    const map = new Map<string, CourseModule>();
    for (const m of modules) map.set(m.id, m);
    return map;
  }, [modules]);

  const allLessonsSmartMap = useMemo(() => {
    const combined = new Map<string, ReturnType<typeof buildSmartLessonDisplayMap> extends Map<string, infer V> ? V : never>();
    const byMod = new Map<string, Lesson[]>();
    for (const l of lessons) {
      const list = byMod.get(l.moduleId) || [];
      list.push(l);
      byMod.set(l.moduleId, list);
    }
    for (const [modId, group] of byMod.entries()) {
      const subMap = buildSmartLessonDisplayMap(group, moduleById.get(modId) || null);
      for (const [id, info] of subMap.entries()) {
        combined.set(id, info);
      }
    }
    return combined;
  }, [lessons, moduleById]);

  const semesterModules = useMemo(() => {
    return modules.filter((m) => getModuleSemester(m) === semester);
  }, [modules, semester]);

  const orderedWithPins = useMemo(() => {
    const base = semesterModules;
    if (pinnedModuleIds.length === 0) return base;
    const pinned = base.filter((m) => pinnedSet.has(m.id));
    const rest = base.filter((m) => !pinnedSet.has(m.id));
    return [...pinned, ...rest];
  }, [semesterModules, pinnedModuleIds, pinnedSet]);

  const filteredModules = orderedWithPins;

  // Spotlight search results across ALL modules & lessons (works seamlessly across S1/S2)
  const searchModuleMatches = useMemo(() => {
    if (!normalizedQuery) return modules.slice(0, 6);
    return modules
      .filter((m) => {
        const abbr = getModuleAbbreviation(m);
        const haystack = norm(
          [abbr, m.code, m.title, m.shortTitle, m.subtitle, ...(m.keywords || [])]
            .filter(Boolean)
            .join(' ')
        );
        return haystack.includes(normalizedQuery);
      })
      .slice(0, 5);
  }, [modules, normalizedQuery]);

  const searchLessonMatches = useMemo(() => {
    if (!normalizedQuery) {
      return lastLesson ? [lastLesson] : lessons.slice(0, 4);
    }
    return lessons
      .filter((l) => {
        const parent = moduleById.get(l.moduleId);
        const parentAbbr = parent ? getModuleAbbreviation(parent) : '';
        const haystack = norm(
          [l.title, l.summaryText, ...(l.keywords || []), parent?.title, parentAbbr]
            .filter(Boolean)
            .join(' ')
        );
        return haystack.includes(normalizedQuery);
      })
      .slice(0, 10);
  }, [lessons, moduleById, normalizedQuery, lastLesson]);

  const semesterMenuItems: PopoverMenuItem[] = [
    {
      id: 'sem-s1',
      label: 'S1',
      icon: CalendarDays,
      active: semester === 'S1',
      onSelect: () => setSemester('S1'),
    },
    {
      id: 'sem-s2',
      label: 'S2',
      icon: CalendarDays,
      active: semester === 'S2',
      onSelect: () => setSemester('S2'),
    },
  ];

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
        label: resumeTarget ? t.continueStudy : mod.title,
        icon: BookOpen,
        onSelect: () => (resumeTarget ? onOpenLesson(resumeTarget) : onOpenModule(mod.id)),
      },
      {
        id: 'practice',
        label: t.exercises,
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
        label: `Hors ligne (${modLessons.length} · ~${formatBytesCompact(modApproxBytes)})`,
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
          label: 'Monter',
          icon: ArrowUp,
          disabled: idx === 0,
          onSelect: () => onMoveModuleByStep(filteredModules, mod.id, 'up'),
        },
        {
          id: 'down',
          label: 'Descendre',
          icon: ArrowDown,
          disabled: idx === filteredModules.length - 1,
          onSelect: () => onMoveModuleByStep(filteredModules, mod.id, 'down'),
        }
      );
    }

    if ((hasCustomLessons || hasCustomModuleOrder) && studentItems.length < 7) {
      studentItems.push({
        id: 'reset-order',
        label: 'Réinitialiser l’ordre',
        icon: RotateCcw,
        onSelect: () => {
          if (hasCustomLessons) {
            onResetLessonsOrderForModule(mod.id);
          } else {
            onResetModuleOrder();
          }
        },
      });
    }

    const items: PopoverMenuItem[] = studentItems.slice(0, 7);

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

  if (isLoading && modules.length === 0) {
    return (
      <div className="space-y-4 mc-view-enter">
        <div className="mc-skeleton h-[132px] w-full rounded-[26px]" />
        <div className="flex gap-2.5">
          <div className="mc-skeleton h-[46px] flex-1 rounded-[16px]" />
          <div className="mc-skeleton h-[46px] w-[108px] rounded-[16px]" />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="mc-skeleton col-span-2 h-[142px] rounded-[24px]" />
          <div className="mc-skeleton h-[136px] rounded-[24px]" />
          <div className="mc-skeleton h-[136px] rounded-[24px]" />
        </div>
      </div>
    );
  }

  return (
    <div data-section="cours" className="space-y-4 mc-view-enter">
      {/* 1. Deep Forest Emerald Welcome Banner with Alive Violet Ambient Glows */}
      <section className="mc-welcome-stage rounded-[26px] px-5 py-5 sm:px-7 sm:py-6">
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="font-editorial text-[26px] font-bold leading-tight tracking-tight text-white sm:text-[32px]">
              {t.welcomePrefix}, {firstName}
            </h1>
            <p className="mt-1 text-[13.5px] font-medium text-white/80 sm:text-[14px]">
              {t.welcomeSubtitle}
            </p>
            <p className="mt-2.5 text-[12px] font-medium text-[#BBF7D0] tabular-nums">
              {t.modulesSummary(modules.length, lessons.length)}
            </p>
          </div>

          {lastLesson && (
            <button
              type="button"
              onClick={() => onOpenLesson(lastLesson)}
              className="inline-flex min-h-[44px] max-w-full shrink-0 items-center justify-center gap-2 self-start rounded-[14px] border border-white/22 bg-white/12 px-4 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/18 active:scale-[0.96] sm:self-auto"
            >
              <span className="max-w-[190px] truncate">
                {t.continueStudy} ·{' '}
                {allLessonsSmartMap.get(lastLesson.id)?.displayTitle ||
                  formatLessonDisplayTitle(lastLesson.title, moduleById.get(lastLesson.moduleId))}
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 rtl:rotate-180" strokeWidth={2.2} />
            </button>
          )}
        </div>
      </section>

      {/* 2. Compact Controls Row: Elongated Icon Search Pill + Single-Semester Dropdown (S1 ▾) */}
      <div className="flex min-h-[42px] items-center justify-between gap-3 px-0.5">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label={t.searchModulesPlaceholder}
          className="flex h-[42px] w-[124px] items-center justify-center rounded-full border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)]/75 shadow-[0_4px_12px_-6px_rgba(11,31,20,0.14)] transition hover:border-[var(--primary)]/40 hover:text-[var(--primary)] active:scale-[0.95] sm:w-[152px]"
        >
          <Search className="h-[18px] w-[18px]" strokeWidth={2} />
        </button>

        {/* Shows ONLY current semester; tapping reveals S1 / S2 dropdown */}
        <ActionPopoverMenu
          menuId="semester_switcher"
          ariaLabel="Semester"
          items={semesterMenuItems}
          buttonClassName="inline-flex h-[40px] items-center gap-1 rounded-full border border-[var(--outline)] bg-[var(--surface)] px-3.5 font-condensed text-[17px] font-extrabold leading-none tracking-wide text-[var(--primary)] shadow-[0_4px_12px_-6px_rgba(11,31,20,0.12)] hover:border-[var(--primary)]/40"
          customTrigger={
            <>
              <span>{semester}</span>
              <ChevronDown className="h-4 w-4 text-[var(--primary)]/80" strokeWidth={2.4} />
            </>
          }
        />
      </div>

      {/* Active Module Offline Batch Download Progress */}
      {moduleDownloadState && (
        <div className="mc-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-[var(--ink)] tabular-nums">
              {moduleDownloadState.running
                ? `${moduleDownloadState.done}/${moduleDownloadState.total}`
                : moduleDownloadState.failed > 0
                ? `${moduleDownloadState.failed} err`
                : `${moduleDownloadState.done}/${moduleDownloadState.total} OK`}
            </p>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
              <div
                className="h-full rounded-full bg-[var(--primary)] transition-all duration-200"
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
              {t.close}
            </button>
          ) : moduleDownloadState.failed > 0 && onDownloadModuleOffline ? (
            <button
              type="button"
              onClick={() => onDownloadModuleOffline(moduleDownloadState.moduleId)}
              className="mc-btn-secondary min-h-[36px] px-3 text-xs text-[var(--primary)]"
            >
              {t.sync}
            </button>
          ) : null}
        </div>
      )}

      {/* Discreet one-time gesture tip */}
      {!reorderHintSeen && !filterActive && filteredModules.length > 1 && (
        <div className="flex items-center justify-between gap-2 px-1 text-[11.5px] text-[var(--muted)]">
          <span>Astuce : appui long sur un module pour le déplacer.</span>
          <button
            type="button"
            onClick={onDismissReorderHint}
            aria-label={t.close}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-[var(--surface-variant)]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.8} />
          </button>
        </div>
      )}

      {/* 3. Bento Creative Module Grid */}
      {filteredModules.length === 0 ? (
        <div className="mc-card flex flex-col items-center justify-center p-8 text-center sm:p-10">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--violet-soft)] text-[var(--violet)]">
            <BookOpen className="h-6 w-6" strokeWidth={1.7} />
          </div>
          <p className="mt-3 text-base font-bold text-[var(--ink)]">
            {semester === 'S2' && semesterModules.length === 0
              ? t.noS2Title
              : modules.length === 0
              ? t.noModulesTitle
              : t.noModulesSearch}
          </p>
          <p className="mt-1 max-w-xs text-xs text-[var(--muted)]">
            {semester === 'S2' && semesterModules.length === 0
              ? t.noS2Desc
              : !isOnline && modules.length === 0
              ? 'Offline'
              : ''}
          </p>
          {semester === 'S2' && semesterModules.length === 0 ? (
            <button
              type="button"
              onClick={() => setSemester('S1')}
              className="mc-btn-primary mt-4 min-h-[44px] text-sm"
            >
              {t.backToS1}
            </button>
          ) : (
            modules.length === 0 &&
            onRefreshData && (
              <button
                type="button"
                onClick={() => void onRefreshData()}
                className="mc-btn-primary mt-4 min-h-[44px] text-sm"
              >
                {t.sync}
              </button>
            )
          )}
        </div>
      ) : (
        <section aria-label={t.navCours} className="pb-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:gap-3.5 lg:grid-cols-4">
            {filteredModules.map((mod, idx) => {
              const counts = lessonCounts.get(mod.id) || { total: 0, done: 0 };
              const isModuleComplete = counts.total > 0 && counts.done === counts.total;
              const animateMilestone = justCompletedModuleId === mod.id;
              const dragProps = getItemProps(mod.id, idx);
              const tone = getModuleTone(mod.artworkKey, mod.code, mod.title);
              const abbr = getModuleAbbreviation(mod);
              const isPinned = pinnedSet.has(mod.id);
              const spanClass = filterActive
                ? 'col-span-1 sm:col-span-1 lg:col-span-1'
                : getBentoSpanClass(mod, filteredModules.length, isPinned);
              const isWide = spanClass.includes('col-span-2');

              return (
                <div
                  key={mod.id}
                  ref={dragProps.ref}
                  onPointerDown={dragProps.onPointerDown}
                  onContextMenu={dragProps.onContextMenu}
                  style={{
                    ...dragProps.style,
                    background: dragProps.isDraggedItem ? tone.soft : tone.cardBg,
                    borderColor: dragProps.isDraggedItem ? tone.accent : tone.border,
                    boxShadow: dragProps.isDraggedItem
                      ? undefined
                      : tone.shadow,
                  }}
                  className={`${spanClass} ${
                    dragProps.isDraggedItem
                      ? 'flex min-h-[144px] items-center justify-center rounded-[24px] border-2 border-dashed'
                      : 'group relative flex flex-col justify-between overflow-hidden rounded-[24px] border p-4 select-none transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.975]'
                  }`}
                >
                  {!dragProps.isDraggedItem && (
                    <>
                      {/* Subtle unobstructed oversized decorative illustration motif */}
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute ${
                          isWide ? '-bottom-3 end-2' : '-bottom-3 -end-2.5'
                        }`}
                      >
                        <ModuleArtwork
                          artworkKey={mod.artworkKey}
                          code={mod.code}
                          title={mod.title}
                          size={isWide ? 'lg' : 'md'}
                          variant="watermark"
                        />
                      </div>

                      <div className="relative flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (shouldSuppressClick()) return;
                            onOpenModule(mod.id);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-3 text-start"
                        >
                          <ModuleArtwork
                            artworkKey={mod.artworkKey}
                            code={mod.code}
                            title={mod.title}
                            size={isWide ? 'md' : 'sm'}
                          />
                          {isWide && (
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span
                                  style={{ color: tone.accent }}
                                  className="font-condensed text-[24px] font-extrabold leading-none tracking-tight"
                                >
                                  {abbr}
                                </span>
                                {isPinned && (
                                  <Pin
                                    className="h-3.5 w-3.5 shrink-0 text-[var(--gold)]"
                                    strokeWidth={2.2}
                                  />
                                )}
                              </div>
                              <p className="mt-1 line-clamp-2 text-[12.5px] font-semibold leading-snug text-[var(--ink)]/82">
                                {mod.title}
                              </p>
                            </div>
                          )}
                        </button>

                        <div data-no-drag="true" className="-me-1.5 -mt-1.5 shrink-0">
                          <ActionPopoverMenu
                            menuId={`mod_${mod.id}`}
                            ariaLabel={`Actions ${abbr}`}
                            items={buildModuleMenuItems(mod, idx)}
                            buttonClassName="h-9 w-9 rounded-full"
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (shouldSuppressClick()) return;
                          onOpenModule(mod.id);
                        }}
                        className="relative mt-4 block w-full text-start"
                      >
                        {!isWide && (
                          <>
                            <div className="flex items-center gap-1.5">
                              <h2
                                style={{ color: tone.accent }}
                                className={`font-condensed font-extrabold leading-none tracking-tight ${
                                  abbr.length >= 7 ? 'text-[19px] sm:text-[21px]' : 'text-[22px]'
                                }`}
                              >
                                {abbr}
                              </h2>
                              {isPinned && (
                                <Pin
                                  className="h-3 w-3 shrink-0 text-[var(--gold)]"
                                  strokeWidth={2.2}
                                />
                              )}
                            </div>
                            <p className="mt-1 line-clamp-2 text-[11.5px] font-semibold leading-snug text-[var(--ink)]/82">
                              {mod.title}
                            </p>
                          </>
                        )}

                        <div
                          className={`flex items-center gap-2 text-[12px] font-bold text-[var(--ink)]/85 tabular-nums ${
                            isWide ? 'mt-1' : 'mt-3.5'
                          }`}
                        >
                          <span>{t.coursesCount(counts.total)}</span>
                          {isModuleComplete && (
                            <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--success)]">
                              · <MilestoneFlagIcon size={11} animate={animateMilestone} />{' '}
                              {t.completedLabel}
                            </span>
                          )}
                        </div>
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Floating Card Following Pointer During Drag */}
      {isDragging &&
        draggingItem &&
        floatingOverlayStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={floatingOverlayStyle}
            className="liquid-glass-modal flex items-center gap-3 rounded-[24px] p-3.5 pe-8"
          >
            <ModuleArtwork
              artworkKey={draggingItem.artworkKey}
              code={draggingItem.code}
              title={draggingItem.title}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <p className="font-condensed text-[20px] font-extrabold leading-none text-[var(--primary)]">
                {getModuleAbbreviation(draggingItem)}
              </p>
              <p className="mt-0.5 truncate text-[12px] font-medium text-[var(--muted)]">
                {draggingItem.title}
              </p>
            </div>
          </div>,
          document.body
        )}

      {/* Top-Anchored Spotlight Search Overlay (Always Sits Comfortably Above Mobile Keyboard) */}
      {searchOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.searchModulesPlaceholder}
            className="fixed inset-0 z-[130] flex flex-col items-center px-3 sm:px-6 mc-backdrop-in"
            style={{
              paddingTop: 'max(14px, calc(env(safe-area-inset-top) + 10px))',
              backgroundColor: 'rgba(6, 26, 15, 0.36)',
              backdropFilter: 'blur(4px)',
              WebkitBackdropFilter: 'blur(4px)',
            }}
            onClick={closeSearch}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                maxHeight: viewportH ? `${Math.max(220, viewportH - 36)}px` : '68dvh',
              }}
              className="liquid-glass-modal flex w-full max-w-[560px] flex-col overflow-hidden rounded-[26px] border border-white/60 shadow-[0_24px_56px_-16px_rgba(6,37,21,0.38)] dark:border-white/15 mc-menu-spring"
            >
              {/* Search input header */}
              <div className="flex items-center gap-2 border-b border-[var(--outline)]/70 px-3.5 py-2.5">
                <Search
                  className="h-[19px] w-[19px] shrink-0 text-[var(--primary)]"
                  strokeWidth={2.1}
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') closeSearch();
                  }}
                  placeholder={t.searchModulesPlaceholder}
                  aria-label={t.searchModulesPlaceholder}
                  className="h-[42px] min-w-0 flex-1 bg-transparent text-[15px] font-medium text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none"
                />
                <button
                  type="button"
                  onClick={closeSearch}
                  aria-label={t.close}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-variant)]/80 text-[var(--ink)]/75 transition active:scale-90"
                >
                  <X className="h-4 w-4" strokeWidth={2.2} />
                </button>
              </div>

              {/* Scrollable suggestions right above the keyboard */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-3">
                {/* Direct Lesson Results (with quick Exercices button!) */}
                {searchLessonMatches.length > 0 && (
                  <div className="space-y-1.5">
                    {searchLessonMatches.map((lesson, idx) => {
                      const parentMod = moduleById.get(lesson.moduleId);
                      const parentAbbr = parentMod ? getModuleAbbreviation(parentMod) : '';
                      const visual = getLessonTopicVisual(lesson, idx);
                      const TopicIcon = visual.icon;

                      return (
                        <div
                          key={lesson.id}
                          className="flex items-center gap-2 rounded-[16px] border border-[var(--outline)]/70 bg-[var(--surface)]/92 p-2 transition hover:border-[var(--primary)]/35"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              closeSearch();
                              onOpenLesson(lesson);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-start active:scale-[0.98] transition"
                          >
                            <span
                              style={{ backgroundColor: visual.soft, color: visual.accent }}
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]"
                              aria-hidden="true"
                            >
                              <TopicIcon className="h-[18px] w-[18px]" strokeWidth={2} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13.5px] font-semibold text-[var(--ink)]">
                                {allLessonsSmartMap.get(lesson.id)?.displayTitle ||
                                  formatLessonDisplayTitle(lesson.title, parentMod)}
                              </span>
                              {parentAbbr && (
                                <span
                                  style={{ color: visual.accent }}
                                  className="block font-condensed text-[11.5px] font-bold tracking-wide opacity-90"
                                >
                                  {parentAbbr}
                                </span>
                              )}
                            </span>
                          </button>

                          {/* Direct Quick Exercices action right beside every lesson result */}
                          <button
                            type="button"
                            onClick={() => {
                              closeSearch();
                              if (onOpenQuickQuiz) onOpenQuickQuiz(lesson);
                              else onPracticeLesson(lesson);
                            }}
                            aria-label={`${t.exercises} · ${lesson.title}`}
                            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[12px] bg-[var(--primary-soft)] px-2.5 text-[11.5px] font-bold text-[var(--primary)] transition hover:opacity-90 active:scale-92"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                            <span>{t.exercises}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Matching Modules (clean compact grid/chips) */}
                {searchModuleMatches.length > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    {searchModuleMatches.map((mod) => {
                      const tone = getModuleTone(mod.artworkKey, mod.code, mod.title);
                      const abbr = getModuleAbbreviation(mod);
                      return (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => {
                            closeSearch();
                            onOpenModule(mod.id);
                          }}
                          style={{
                            background: tone.cardBg,
                            borderColor: tone.border,
                          }}
                          className="flex min-w-0 items-center gap-2.5 rounded-[16px] border p-2.5 text-start transition active:scale-[0.96]"
                        >
                          <ModuleArtwork
                            artworkKey={mod.artworkKey}
                            code={mod.code}
                            title={mod.title}
                            size="sm"
                          />
                          <span className="min-w-0 flex-1">
                            <span
                              style={{ color: tone.accent }}
                              className="block truncate font-condensed text-[16px] font-extrabold leading-none"
                            >
                              {abbr}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] font-medium text-[var(--ink)]/70">
                              {t.coursesCount(lessonCounts.get(mod.id)?.total || 0)}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {normalizedQuery &&
                  searchLessonMatches.length === 0 &&
                  searchModuleMatches.length === 0 && (
                    <div className="py-6 text-center text-[13px] font-medium text-[var(--muted)]">
                      {t.noModulesSearch}
                    </div>
                  )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Admin-Only Rename & Delete Modals */}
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
                  } cours liés).`
                : ''
            }
            safeLabel="Annuler"
            confirmLabel="Supprimer"
            intent="destructive"
            busy={adminBusy}
            onCancel={() => setModuleToDelete(null)}
            onConfirm={() => void handleAdminDeleteModule()}
          />
        </>
      )}
    </div>
  );
};
