import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  BookOpen,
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
import { getModuleAbbreviation, getModuleSemester } from '../lib/moduleMeta';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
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
  onRefreshData?: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

/**
 * Deterministic Bento rhythm so modules feel creative and distinct without orphan gaps:
 * On a 2-column mobile grid: wide tile (col-span-2) at index 0, then pairs (1,1),
 * repeating every 5 items when there are plenty of modules — and smartly widening the
 * last lone tile if the remaining count would be odd.
 */
function getBentoSpanClass(idx: number, total: number, isPinned: boolean): string {
  if (total === 1) return 'col-span-2 lg:col-span-2';
  if (isPinned) return 'col-span-2 lg:col-span-2';

  // Pattern on 2-col mobile: [2, 1, 1, 1, 1] -> rows of (2), (1+1), (1+1)
  const mod5 = idx % 5;
  const isWideMobile = total >= 3 && mod5 === 0;

  // On desktop 4-col grid: featured tile spans 2 cols
  if (isWideMobile) {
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
  onRefreshData,
  onNotify,
}) => {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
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

  const trimmedQuery = query.trim().toLowerCase();
  const filterActive = Boolean(trimmedQuery);
  const pinnedSet = useMemo(() => new Set(pinnedModuleIds), [pinnedModuleIds]);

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

  const filteredModules = useMemo(() => {
    if (!trimmedQuery) return orderedWithPins;
    return orderedWithPins.filter((m) => {
      const abbr = getModuleAbbreviation(m);
      const haystack = [abbr, m.code, m.title, m.shortTitle, m.subtitle, ...m.keywords]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(trimmedQuery);
    });
  }, [orderedWithPins, trimmedQuery]);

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
                {t.continueStudy} · {lastLesson.title}
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 rtl:rotate-180" strokeWidth={2.2} />
            </button>
          )}
        </div>
      </section>

      {/* 2. Compact Controls Row: Icon-Only Search + Minimal S1 / S2 Slash Switcher */}
      <div className="flex min-h-[42px] items-center justify-between gap-3 px-0.5">
        <div
          className={`flex items-center transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            searchOpen ? 'min-w-0 flex-1' : 'shrink-0'
          }`}
        >
          {searchOpen ? (
            <div className="relative w-full">
              <Search
                className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-[var(--primary)]"
                strokeWidth={2}
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setQuery('');
                    setSearchOpen(false);
                  }
                }}
                placeholder={t.searchModulesPlaceholder}
                aria-label={t.searchModulesPlaceholder}
                className="h-[42px] w-full rounded-full border border-[var(--primary)]/35 bg-[var(--surface)] pe-9 ps-10 text-[14px] font-medium text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none ring-2 ring-[var(--primary)]/12 transition"
              />
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSearchOpen(false);
                }}
                aria-label={t.close}
                className="absolute top-1/2 end-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[var(--muted)] transition hover:bg-[var(--surface-variant)] active:scale-90"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2.2} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearchOpen(true);
                window.setTimeout(() => searchInputRef.current?.focus(), 20);
              }}
              aria-label={t.searchModulesPlaceholder}
              className="flex h-[42px] w-[42px] items-center justify-center rounded-full border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)]/80 shadow-[0_4px_12px_-6px_rgba(11,31,20,0.12)] transition hover:border-[var(--primary)]/40 hover:text-[var(--primary)] active:scale-90"
            >
              <Search className="h-[18px] w-[18px]" strokeWidth={2} />
            </button>
          )}
        </div>

        {/* Ultra-compact inline S1 / S2 slash switcher */}
        <div
          role="group"
          aria-label="Semester"
          dir="ltr"
          className="inline-flex shrink-0 items-center gap-0.5 select-none"
        >
          <button
            type="button"
            aria-pressed={semester === 'S1'}
            onClick={() => setSemester('S1')}
            className={`min-h-[38px] rounded-[10px] px-1.5 font-condensed text-[18px] leading-none tracking-wide transition-all duration-180 active:scale-90 ${
              semester === 'S1'
                ? 'font-extrabold text-[var(--primary)]'
                : 'font-semibold text-[var(--subtle)] hover:text-[var(--ink)]'
            }`}
          >
            S1
          </button>
          <span
            aria-hidden="true"
            className="text-[16px] font-light text-[var(--outline)] px-0.5"
          >
            /
          </span>
          <button
            type="button"
            aria-pressed={semester === 'S2'}
            onClick={() => setSemester('S2')}
            className={`min-h-[38px] rounded-[10px] px-1.5 font-condensed text-[18px] leading-none tracking-wide transition-all duration-180 active:scale-90 ${
              semester === 'S2'
                ? 'font-extrabold text-[var(--primary)]'
                : 'font-semibold text-[var(--subtle)] hover:text-[var(--ink)]'
            }`}
          >
            S2
          </button>
        </div>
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
        <section aria-label={t.navCours}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-3.5 lg:grid-cols-4">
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
                : getBentoSpanClass(idx, filteredModules.length, isPinned);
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
                      : `0 10px 24px -16px ${tone.accent}66`,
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
                              <p className="mt-1 line-clamp-2 text-[12.5px] font-medium leading-snug text-[var(--ink)]/70">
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
                            <p className="mt-1 line-clamp-2 text-[11.5px] font-medium leading-snug text-[var(--ink)]/70">
                              {mod.title}
                            </p>
                          </>
                        )}

                        <div
                          className={`flex items-center gap-2 text-[12px] font-semibold text-[var(--ink)]/80 tabular-nums ${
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
