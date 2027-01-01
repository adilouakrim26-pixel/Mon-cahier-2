import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson } from '../types';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import { formatFriendlyFirestoreError } from '../lib/firebase';
import { deleteModuleById, renameModuleTitle } from '../lib/adminOps';
import { ActionPopoverMenu, type PopoverMenuItem } from './ActionPopoverMenu';
import { ConfirmDialog } from './ConfirmDialog';
import { RenameDialog } from './AdminQuickModals';
import { ModuleArtwork } from './ModuleArtwork';
import { GoalRing, MilestoneFlagIcon, TriSpinLoader, VerifyCheckIcon } from './MicroMotions';

interface ModulesViewProps {
  modules: CourseModule[];
  lessons: Lesson[];
  completedLessonIds: Set<string>;
  lastLesson: Lesson | null;
  isLoading?: boolean;
  isOnline?: boolean;
  isAdmin?: boolean;
  lessonQuestionCounts: Map<string, number>;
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
  completedLessonIds,
  lastLesson,
  isLoading = false,
  isOnline = true,
  isAdmin = false,
  lessonQuestionCounts,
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

  const filteredModules = useMemo(() => {
    if (!trimmedQuery) return modules;
    return modules.filter((m) => {
      const haystack = [m.code, m.title, m.shortTitle, m.subtitle, ...m.keywords]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(trimmedQuery);
    });
  }, [modules, trimmedQuery]);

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
      <div className="space-y-4 mc-animate-in">
        <div className="mc-card flex flex-col items-center justify-center gap-3 rounded-[22px] px-6 py-10 text-center">
          <TriSpinLoader size={28} label="Chargement de vos cours" className="text-[var(--primary)]" />
          <p className="font-display text-base font-semibold text-[var(--ink)]">
            Chargement de vos cours…
          </p>
          <p className="text-xs text-[var(--subtle)]">
            Préparation de vos modules et leçons enregistrés.
          </p>
        </div>
        <div className="mx-auto grid max-w-[960px] grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="h-24 animate-pulse rounded-[22px] bg-[var(--surface)]" />
          <div className="h-24 animate-pulse rounded-[22px] bg-[var(--surface)]" />
          <div className="h-24 animate-pulse rounded-[22px] bg-[var(--surface)]" />
          <div className="h-24 animate-pulse rounded-[22px] bg-[var(--surface)]" />
        </div>
      </div>
    );
  }

  // Never display 0 modules / empty messages while data is loading
  if (isLoading && modules.length === 0) {
    return (
      <div className="space-y-4 mc-animate-in">
        <div className="mc-card flex flex-col items-center justify-center gap-3 rounded-[22px] px-6 py-10 text-center">
          <TriSpinLoader size={28} label="Chargement de vos cours" className="text-[var(--primary)]" />
          <p className="font-display text-base font-semibold text-[var(--ink)]">
            Chargement de vos cours…
          </p>
          <p className="text-xs text-[var(--subtle)]">
            Préparation de vos modules et leçons enregistrés.
          </p>
        </div>
        <div className="mx-auto grid max-w-[960px] grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="h-24 animate-pulse rounded-[22px] bg-[var(--surface)]" />
          <div className="h-24 animate-pulse rounded-[22px] bg-[var(--surface)]" />
          <div className="h-24 animate-pulse rounded-[22px] bg-[var(--surface)]" />
          <div className="h-24 animate-pulse rounded-[22px] bg-[var(--surface)]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 mc-animate-in">
      {/* Compact Essential Header Card */}
      <section className="hero-emerald overflow-hidden rounded-[20px] shadow-sm">
        <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-3.5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wide text-[#F2D79A]">
              Programme IPS1 · UM6SS
            </p>
            <h1 className="font-editorial text-xl font-bold tracking-tight text-white sm:text-2xl">
              Vos cours & modules
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-[#E4F1EC] tabular-nums">
            <span>
              <strong className="font-mono-num text-sm font-bold text-white">
                {modules.length}
              </strong>{' '}
              modules
            </span>
            <span aria-hidden="true" className="opacity-50">
              ·
            </span>
            <span>
              <strong className="font-mono-num text-sm font-bold text-white">
                {lessons.length}
              </strong>{' '}
              cours
            </span>
            <span aria-hidden="true" className="opacity-50">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5">
              <GoalRing
                size={20}
                percent={overallPercent}
                className="text-[#F2D79A]"
                trackClassName="opacity-25"
              />
              <span>
                <strong className="font-mono-num text-sm font-bold text-[#F2D79A]">
                  {totalCompleted}
                </strong>{' '}
                lus ({overallPercent}%)
              </span>
            </span>
          </div>
        </div>

        <div className="h-[3px] w-full bg-white/15">
          <div
            className="h-full bg-gradient-to-r from-[#D4AF6A] to-[#F2D79A] transition-all duration-300"
            style={{ width: `${overallPercent}%` }}
          />
        </div>
      </section>

      {/* Quick Resume Last Lesson (effortless 1-tap access) */}
      {lastLesson && !filterActive && (
        <section className="mc-card flex flex-col gap-3 rounded-[22px] border-[var(--gold)]/45 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold tracking-wide text-[var(--gold-ink)] dark:text-[var(--gold)]">
              Reprendre ma lecture
            </p>
            <p className="mt-0.5 truncate font-display text-[15px] font-bold text-[var(--ink)]">
              {lastLesson.title}
            </p>
            <p className="truncate text-xs text-[var(--subtle)]">
              {lastLesson.moduleTitle || 'Module IPS1'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenLesson(lastLesson)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] transition active:scale-[0.98] sm:flex-none"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Lire</span>
            </button>
            <button
              type="button"
              onClick={() => onPracticeLesson(lastLesson)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-4 text-xs font-bold text-[var(--ink)] transition active:scale-[0.98] sm:flex-none"
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-[var(--primary)]" />
              <span>Exercices</span>
            </button>
          </div>
        </section>
      )}

      {/* Search Bar */}
      <div className="relative max-w-md">
        <Search
          className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Chercher un module ou un cours…"
          aria-label="Chercher un module ou un cours"
          className="min-h-[48px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--surface)] pe-10 ps-10 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none transition focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/15"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Effacer la recherche"
            className="absolute top-1/2 end-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-[var(--subtle)] hover:bg-[var(--surface-variant)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* First-time discreet gesture hint (auto-vanishes permanently after use or dismiss) */}
      {!reorderHintSeen && !filterActive && filteredModules.length > 1 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)] px-3.5 py-2 text-xs text-[var(--muted)]">
          <span>Astuce : appui long sur une carte pour réorganiser votre ordre personnel.</span>
          <button
            type="button"
            onClick={onDismissReorderHint}
            aria-label="Fermer l’astuce"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--subtle)] hover:bg-[var(--surface-variant)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Direct Lesson Matches while searching */}
      {trimmedQuery && matchedLessons.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-bold tracking-wide text-[var(--subtle)]">
            Cours correspondants ({matchedLessons.length})
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {matchedLessons.map((lesson) => {
              const isDone = completedLessonIds.has(lesson.id);
              return (
                <div
                  key={lesson.id}
                  className="mc-card relative flex items-center gap-2.5 rounded-2xl p-3 pe-1"
                >
                  <button
                    type="button"
                    onClick={() => onOpenLesson(lesson)}
                    className="min-w-0 flex-1 text-start"
                  >
                    <div className="flex items-center gap-1.5">
                      {isDone && (
                        <VerifyCheckIcon
                          size={16}
                          done
                          animate={justToggledLessonId === lesson.id}
                        />
                      )}
                      <p className="truncate text-sm font-semibold text-[var(--ink)]">
                        {lesson.title}
                      </p>
                      {isDone && (
                        <span className="shrink-0 text-[11px] font-semibold text-[var(--success)]">
                          Terminé
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[var(--subtle)]">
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

      {/* Module Cards — 2-column grid with top-end 3-dot menu & 400ms long-press drag */}
      {filteredModules.length === 0 && matchedLessons.length === 0 ? (
        <div className="mc-card rounded-3xl p-8 text-center sm:p-10">
          <p className="font-display text-base font-semibold text-[var(--ink)]">
            {modules.length === 0
              ? 'Aucun cours disponible pour le moment.'
              : 'Aucun résultat trouvé'}
          </p>
          <p className="mt-1.5 text-sm text-[var(--subtle)]">
            {modules.length === 0
              ? isOnline
                ? 'Connectez-vous à Internet, puis touchez Synchroniser.'
                : 'Vous êtes hors ligne et aucun cours n’est encore enregistré. Connectez-vous à Internet, puis touchez Synchroniser.'
              : 'Essayez avec un autre mot-clé.'}
          </p>
          {modules.length === 0 && onRefreshData && (
            <button
              type="button"
              onClick={() => void onRefreshData()}
              className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[var(--primary)] px-5 text-xs font-bold text-[var(--on-primary)] transition active:scale-95"
            >
              Synchroniser
            </button>
          )}
        </div>
      ) : filteredModules.length > 0 ? (
        <div className="mx-auto grid max-w-[960px] grid-cols-1 gap-3 sm:grid-cols-2">
          {filteredModules.map((mod, idx) => {
            const counts = lessonCounts.get(mod.id) || { total: 0, done: 0 };
            const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
            const isModuleComplete = counts.total > 0 && counts.done === counts.total;
            const animateMilestone = justCompletedModuleId === mod.id;
            const dragProps = getItemProps(mod.id, idx);

            return (
              <div
                key={mod.id}
                ref={dragProps.ref}
                onPointerDown={dragProps.onPointerDown}
                onContextMenu={dragProps.onContextMenu}
                style={dragProps.style}
                className={
                  dragProps.isDraggedItem
                    ? 'flex min-h-[104px] items-center justify-center rounded-[22px] border-2 border-dashed border-[var(--primary)]/40 bg-[var(--primary-soft)]/35'
                    : `mc-card relative flex items-stretch gap-2.5 rounded-[22px] p-3.5 select-none ${
                        isDragging ? '' : 'mc-card-hover'
                      }`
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
                      className="flex min-w-0 flex-1 items-center gap-3.5 text-start transition-transform active:scale-[0.99]"
                    >
                      <ModuleArtwork artworkKey={mod.artworkKey} code={mod.code} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] font-medium text-[var(--subtle)]">
                          <span className="font-mono-num font-bold text-[var(--primary)]">
                            {mod.code}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{counts.total} cours</span>
                          {counts.total > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[var(--ink)] tabular-nums">
                                {pct}% lu
                              </span>
                            </>
                          )}
                          {isModuleComplete && (
                            <span className="inline-flex items-center gap-1 font-semibold text-[var(--success)]">
                              <MilestoneFlagIcon
                                size={14}
                                animate={animateMilestone}
                              />
                              <span>Terminé</span>
                            </span>
                          )}
                        </div>
                        <h2 className="mt-0.5 font-display text-[15px] font-bold leading-snug text-[var(--ink)]">
                          {mod.title}
                        </h2>
                        {counts.total > 0 && (
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                isModuleComplete ? 'bg-[var(--success)]' : 'bg-[var(--primary)]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </button>

                    {/* Upper-end 44x44 three-dot menu + compact labeled Exercices shortcut below */}
                    <div
                      data-no-drag="true"
                      className="flex shrink-0 flex-col items-end justify-between -mt-1.5 -me-1.5"
                    >
                      <ActionPopoverMenu
                        menuId={`mod_${mod.id}`}
                        ariaLabel={`Actions pour ${mod.title}`}
                        items={buildModuleMenuItems(mod, idx)}
                      />
                      <button
                        type="button"
                        onClick={() => onPracticeModule(mod.id)}
                        aria-label={`Exercices pour ${mod.title}`}
                        title="Exercices de ce module"
                        className="mb-1 me-1.5 inline-flex h-8 items-center gap-1 rounded-xl bg-[var(--primary-soft)] px-2.5 text-[11px] font-bold text-[var(--primary)] transition hover:bg-[var(--primary)] hover:text-[var(--on-primary)] active:scale-95"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>Exercices</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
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
            <ModuleArtwork artworkKey={draggingItem.artworkKey} code={draggingItem.code} size="md" />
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
    </div>
  );
};
