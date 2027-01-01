import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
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
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import { formatFriendlyFirestoreError } from '../lib/firebase';
import { deleteModuleById, renameModuleTitle } from '../lib/adminOps';
import { ActionPopoverMenu, type PopoverMenuItem } from './ActionPopoverMenu';
import { ConfirmDialog } from './ConfirmDialog';
import { RenameDialog } from './AdminQuickModals';
import { GlobalSearchBar, type SearchTarget } from './GlobalSearchBar';
import { getModuleTone, ModuleArtwork } from './ModuleArtwork';
import { MilestoneFlagIcon, TriSpinLoader } from './MicroMotions';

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
  pinnedModuleIds = [],
  moduleDownloadState = null,
  onSelectSearchTarget,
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
  const [query, setQuery] = useState('');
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

  // Detect transition to 100% module completion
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

  // 400ms long-press drag reorder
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
      <div className="space-y-5 mc-animate-in">
        <div className="flex flex-col gap-2">
          <div className="mc-skeleton h-8 w-40 rounded-[10px]" />
          <div className="mc-skeleton h-4 w-52 rounded-[8px]" />
        </div>
        <div className="mc-card-hero flex items-center gap-3 px-5 py-6">
          <TriSpinLoader size={22} label="Chargement de vos cours" className="shrink-0 text-[var(--cours)]" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--ink)]">
              Chargement de vos modules…
            </p>
            <p className="text-xs text-[var(--muted)]">
              Préparation de vos cours enregistrés.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="mc-skeleton h-36 rounded-[20px]" />
          <div className="mc-skeleton h-36 rounded-[20px]" />
          <div className="mc-skeleton h-36 rounded-[20px]" />
        </div>
      </div>
    );
  }

  return (
    <div data-section="cours" className="space-y-5 mc-animate-in">
      {/* Clean Top Header: Modules title + icon-only search button */}
      <header className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="min-w-0 flex-1">
          <h1 className="font-editorial text-[29px] sm:text-[34px] font-bold leading-[1.08] text-[var(--ink)]">
            Modules
          </h1>
          <p className="mt-1 text-xs font-medium text-[var(--muted)] tabular-nums">
            {modules.length} modules · {totalCompleted}/{lessons.length} leçons lues ({overallPercent}%)
          </p>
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
      </header>

      {/* Fallback search input only if GlobalSearchBar isn't wired */}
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
            placeholder="Chercher un module…"
            aria-label="Chercher un module"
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

      {/* Discreet one-time gesture tip */}
      {!reorderHintSeen && !filterActive && filteredModules.length > 1 && (
        <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
          <span>Astuce : appui long sur un module pour changer l’ordre.</span>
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

      {/* Modules Only — Harmonized Colored-Framed Cards */}
      {filteredModules.length === 0 ? (
        <div className="mc-card p-8 text-center sm:p-10">
          <BookOpen className="mx-auto h-7 w-7 text-[var(--muted)]" strokeWidth={1.6} />
          <p className="mt-3 text-base font-semibold text-[var(--ink)]">
            {modules.length === 0
              ? 'Aucun module disponible pour le moment.'
              : 'Aucun module trouvé'}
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
      ) : (
        <section aria-label="Liste des modules">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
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
                  style={{
                    ...dragProps.style,
                    borderColor: dragProps.isDraggedItem ? tone.accent : tone.border,
                    backgroundColor: dragProps.isDraggedItem ? tone.soft : undefined,
                  }}
                  className={
                    dragProps.isDraggedItem
                      ? 'flex min-h-[156px] items-center justify-center rounded-[20px] border-2 border-dashed'
                      : 'group relative flex flex-col justify-between overflow-hidden rounded-[20px] border-[1.5px] bg-[var(--surface)] p-4 select-none transition-transform duration-150 active:scale-[0.99]'
                  }
                >
                  {!dragProps.isDraggedItem && (
                    <>
                      {/* Subtle harmonious top tint wash */}
                      <div
                        aria-hidden="true"
                        style={{ backgroundColor: tone.tint }}
                        className="pointer-events-none absolute inset-0"
                      />

                      <div className="relative">
                        <div className="flex items-start justify-between gap-2">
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
                              size="md"
                            />
                            <div className="min-w-0 flex-1">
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
                              <p className="mt-1 text-[11.5px] font-medium text-[var(--muted)] tabular-nums">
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
                          </button>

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
                          <h2 className="line-clamp-2 text-[15.5px] font-bold leading-snug text-[var(--ink)] transition-colors group-hover:text-[var(--primary)]">
                            {mod.title}
                          </h2>
                        </button>
                      </div>

                      <div className="relative mt-3.5">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: isModuleComplete ? 'var(--success)' : tone.accent,
                            }}
                          />
                        </div>
                      </div>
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
    </div>
  );
};
