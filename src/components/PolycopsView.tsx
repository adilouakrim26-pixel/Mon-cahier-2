import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Download,
  Edit3,
  FileText,
  FolderInput,
  Maximize2,
  Printer,
  RotateCcw,
  Search,
  Share2,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson } from '../types';
import { lessonMatchesModule } from '../lib/firestoreData';
import { loadLessonPdfBytes } from '../lib/pdfChunks';
import { listCachedPdfLessonIds } from '../lib/localCache';
import { cacheLessonForOffline, shareLesson } from '../lib/lessonActions';
import { sanitizeExternalUrl } from '../lib/sanitize';
import {
  deleteLessonWithChunks,
  renameLessonTitle,
  updateLessonModule,
} from '../lib/adminOps';
import { formatFriendlyFirestoreError } from '../lib/firebase';
import { useBackHandler } from '../hooks/useBackHandler';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import { ActionPopoverMenu, type PopoverMenuItem } from './ActionPopoverMenu';
import { ConfirmDialog } from './ConfirmDialog';
import { MoveModuleDialog, RenameDialog } from './AdminQuickModals';
import { SafeMarkdown } from './SafeMarkdown';
import { PdfReader } from './PdfReader';
import { PolycopA4Builder } from './PolycopA4Builder';

interface PolycopsViewProps {
  modules: CourseModule[];
  lessons: Lesson[];
  completedLessonIds: Set<string>;
  selectedModuleId: string;
  isAdmin?: boolean;
  initialLessonId?: string | null;
  openReaderOnMount?: boolean;
  directBuilderTrigger?: number;
  lessonQuestionCounts: Map<string, number>;
  favoriteLessonIds: Set<string>;
  reorderHintSeen: boolean;
  hasCustomLessonOrderForModule: (moduleId: string) => boolean;
  applyLessonOrder: (moduleId: string, moduleLessons: Lesson[]) => Lesson[];
  onCommitLessonOrder: (moduleId: string, orderedIds: string[]) => void;
  onMoveLessonByStep: (
    moduleId: string,
    orderedLessons: Lesson[],
    lessonId: string,
    action: 'top' | 'up' | 'down'
  ) => void;
  onResetLessonsOrderForModule: (moduleId: string) => void;
  onToggleFavoriteLesson: (lessonId: string) => void;
  onDismissReorderHint: () => void;
  onConsumeInitialLesson?: () => void;
  onLessonOpen?: (lessonId: string) => void;
  onChangeModuleId: (moduleId: string) => void;
  onToggleComplete: (lessonId: string, markDone: boolean) => Promise<void>;
  onPracticeLesson: (lesson: Lesson) => void;
  onRefreshData?: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

export const PolycopsView: React.FC<PolycopsViewProps> = ({
  modules,
  lessons,
  completedLessonIds,
  selectedModuleId,
  isAdmin = false,
  initialLessonId,
  openReaderOnMount = false,
  directBuilderTrigger = 0,
  lessonQuestionCounts,
  favoriteLessonIds,
  reorderHintSeen,
  hasCustomLessonOrderForModule,
  applyLessonOrder,
  onCommitLessonOrder,
  onMoveLessonByStep,
  onResetLessonsOrderForModule,
  onToggleFavoriteLesson,
  onDismissReorderHint,
  onConsumeInitialLesson,
  onLessonOpen,
  onChangeModuleId,
  onToggleComplete,
  onPracticeLesson,
  onRefreshData,
  onNotify,
}) => {
  const [polycopMode, setPolycopMode] = useState<'builder' | 'reader'>(
    openReaderOnMount || initialLessonId || (selectedModuleId && selectedModuleId !== 'all')
      ? 'reader'
      : 'builder'
  );
  const [search, setSearch] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [activeLessonId, setActiveLessonId] = useState<string | null>(initialLessonId || null);
  const [mobileShowReader, setMobileShowReader] = useState(
    Boolean(openReaderOnMount && initialLessonId)
  );
  const [readerTab, setReaderTab] = useState<'summary' | 'pdf'>('pdf');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [focusFullscreen, setFocusFullscreen] = useState(false);
  const [cachedOfflineIds, setCachedOfflineIds] = useState<Set<string>>(new Set());

  // Admin modal states (rendered strictly when isAdmin === true)
  const [lessonToRename, setLessonToRename] = useState<Lesson | null>(null);
  const [lessonToMove, setLessonToMove] = useState<Lesson | null>(null);
  const [lessonToDelete, setLessonToDelete] = useState<Lesson | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);

  // Chunked Firestore PDF state (cached in IndexedDB for instant offline reads)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfDebug, setPdfDebug] = useState<string | undefined>(undefined);

  const lessonListScrollRef = useRef<HTMLDivElement | null>(null);

  // Hydrate offline-cached PDF flags so card & menu show real state
  useEffect(() => {
    void listCachedPdfLessonIds().then(setCachedOfflineIds);
  }, [lessons.length]);

  // Phone hardware Back button exits mobile lesson reader back to the lesson list (NOT out of the app!)
  useBackHandler(mobileShowReader && !focusFullscreen, 'lesson_reader', () => {
    setMobileShowReader(false);
  });
  useBackHandler(focusFullscreen && readerTab === 'summary', 'summary_focus', () => {
    setFocusFullscreen(false);
  });

  // Lock background scroll on mobile when full-height lesson reader is open
  useEffect(() => {
    if (!mobileShowReader) return;
    const isMobile = window.matchMedia('(max-width: 1023px)').matches;
    if (!isMobile) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileShowReader]);

  // Sync direct jump-to-lesson request from ModulesView
  useEffect(() => {
    if (!initialLessonId) return;
    setPolycopMode('reader');
    setActiveLessonId(initialLessonId);
    if (openReaderOnMount) setMobileShowReader(true);
    onLessonOpen?.(initialLessonId);
    onConsumeInitialLesson?.();
  }, [initialLessonId, openReaderOnMount, onConsumeInitialLesson, onLessonOpen]);

  // Switch cleanly to Reader when coming from a specific module card in Cours
  useEffect(() => {
    if (selectedModuleId && selectedModuleId !== 'all') {
      setPolycopMode('reader');
    }
  }, [selectedModuleId]);

  // Switch back to Polycop A4 Builder whenever user taps Polycop tab directly
  useEffect(() => {
    if (directBuilderTrigger > 0) {
      setPolycopMode('builder');
      setMobileShowReader(false);
      setFocusFullscreen(false);
    }
  }, [directBuilderTrigger]);

  const selectedModule = useMemo(
    () => modules.find((m) => m.id === selectedModuleId) || null,
    [modules, selectedModuleId]
  );

  const isInsideSingleModule = Boolean(selectedModuleId && selectedModuleId !== 'all');
  const reorderAllowed =
    isInsideSingleModule && !search.trim() && !favoritesOnly;

  const filteredLessons = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = lessons.filter((lesson) => {
      if (isInsideSingleModule) {
        const matchesDirect = lesson.moduleId === selectedModuleId;
        const matchesSmart = selectedModule ? lessonMatchesModule(lesson, selectedModule) : false;
        if (!matchesDirect && !matchesSmart) return false;
      }
      if (favoritesOnly && !favoriteLessonIds.has(lesson.id)) return false;
      if (!q) return true;
      const haystack = [lesson.title, lesson.moduleTitle, lesson.fileName, ...lesson.keywords]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    // Apply personal per-module order strictly inside this module
    if (isInsideSingleModule) {
      list = applyLessonOrder(selectedModuleId, list);
    }

    return list;
  }, [
    lessons,
    selectedModuleId,
    selectedModule,
    isInsideSingleModule,
    favoritesOnly,
    favoriteLessonIds,
    search,
    applyLessonOrder,
  ]);

  // 400ms long-press drag reorder (strictly inside a module when search & filters are off)
  const {
    isDragging,
    draggingItem,
    floatingOverlayStyle,
    getItemProps,
    shouldSuppressClick,
  } = useLongPressReorder({
    items: filteredLessons,
    disabled: !reorderAllowed,
    scrollContainerRef: lessonListScrollRef,
    onCommitOrder: (orderedIds) => {
      if (isInsideSingleModule) {
        onCommitLessonOrder(selectedModuleId, orderedIds);
      }
    },
  });

  useEffect(() => {
    if (filteredLessons.length === 0) {
      setActiveLessonId(null);
      return;
    }
    if (!activeLessonId || !filteredLessons.some((l) => l.id === activeLessonId)) {
      setActiveLessonId(filteredLessons[0].id);
    }
  }, [filteredLessons, activeLessonId]);

  const activeIndex = useMemo(
    () => filteredLessons.findIndex((l) => l.id === activeLessonId),
    [filteredLessons, activeLessonId]
  );

  const activeLesson = activeIndex >= 0 ? filteredLessons[activeIndex] : null;
  const nextLesson =
    activeIndex >= 0 && activeIndex < filteredLessons.length - 1
      ? filteredLessons[activeIndex + 1]
      : null;

  const activeIsDone = activeLesson ? completedLessonIds.has(activeLesson.id) : false;
  const safeDriveUrl = activeLesson ? sanitizeExternalUrl(activeLesson.driveUrl) : null;
  const hasChunkedPdf = Boolean(
    activeLesson &&
      ((activeLesson.chunkCount && activeLesson.chunkCount > 0) ||
        activeLesson.contentType === 'pdf')
  );
  const hasPdfAvailable = Boolean(safeDriveUrl || hasChunkedPdf);
  const hasSummary = Boolean(
    activeLesson?.summaryText && activeLesson.summaryText.trim().length > 0
  );

  // Auto-select PDF tab whenever the lesson is a PDF (or has no summary)
  useEffect(() => {
    if (!activeLesson) return;
    if (hasPdfAvailable && (!hasSummary || activeLesson.contentType === 'pdf')) {
      setReaderTab('pdf');
    } else if (hasSummary) {
      setReaderTab('summary');
    } else {
      setReaderTab('pdf');
    }
  }, [activeLesson?.id, hasPdfAvailable, hasSummary, activeLesson?.contentType]);

  // Fetch & reassemble PDF (chunks first, then Drive/Storage via proxy/fetch + IndexedDB cache)
  useEffect(() => {
    setPdfBytes(null);
    setPdfError(null);
    setPdfDebug(undefined);

    if (!activeLesson || !hasPdfAvailable) {
      setPdfLoading(false);
      return;
    }

    let cancelled = false;
    setPdfLoading(true);

    void loadLessonPdfBytes(activeLesson).then((res) => {
      if (cancelled) return;
      setPdfBytes(res.bytes);
      setPdfError(res.error);
      setPdfDebug(res.debugInfo);
      setPdfLoading(false);
      if (res.bytes) {
        setCachedOfflineIds((prev) => {
          if (prev.has(activeLesson.id)) return prev;
          const next = new Set(prev);
          next.add(activeLesson.id);
          return next;
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeLesson?.id, hasPdfAvailable]);

  const handleSelectLesson = (lessonId: string) => {
    setActiveLessonId(lessonId);
    setMobileShowReader(true);
    setFocusFullscreen(false);
    onLessonOpen?.(lessonId);
  };

  const handleToggle = async (lessonId: string, currentlyDone: boolean) => {
    if (togglingId) return;
    setTogglingId(lessonId);
    try {
      await onToggleComplete(lessonId, !currentlyDone);
    } finally {
      setTogglingId(null);
    }
  };

  const handleDownloadOffline = async (lesson: Lesson) => {
    onNotify?.('Enregistrement hors ligne en cours…');
    const res = await cacheLessonForOffline(lesson);
    if (res.ok) {
      setCachedOfflineIds((prev) => {
        const next = new Set(prev);
        next.add(lesson.id);
        return next;
      });
    }
    onNotify?.(res.message);
  };

  const handleShareLesson = async (lesson: Lesson) => {
    const res = await shareLesson(lesson);
    if (res.message) onNotify?.(res.message);
  };

  const handleAdminRenameLesson = async (nextTitle: string) => {
    if (!lessonToRename || !isAdmin) return;
    setAdminBusy(true);
    try {
      await renameLessonTitle(lessonToRename.id, nextTitle);
      setLessonToRename(null);
      onNotify?.('Leçon renommée.');
      await onRefreshData?.();
    } catch (err) {
      onNotify?.(formatFriendlyFirestoreError(err));
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAdminMoveLesson = async (targetMod: CourseModule) => {
    if (!lessonToMove || !isAdmin) return;
    setAdminBusy(true);
    try {
      await updateLessonModule(lessonToMove.id, targetMod.id, targetMod.title);
      setLessonToMove(null);
      onNotify?.(`Leçon déplacée vers ${targetMod.shortTitle || targetMod.title}.`);
      await onRefreshData?.();
    } catch (err) {
      onNotify?.(formatFriendlyFirestoreError(err));
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAdminDeleteLesson = async () => {
    if (!lessonToDelete || !isAdmin) return;
    const target = lessonToDelete;
    setLessonToDelete(null);
    setAdminBusy(true);
    try {
      await deleteLessonWithChunks(target.id);
      if (activeLessonId === target.id) setMobileShowReader(false);
      onNotify?.(`Leçon « ${target.title} » supprimée.`);
      await onRefreshData?.();
    } catch (err) {
      onNotify?.(formatFriendlyFirestoreError(err));
    } finally {
      setAdminBusy(false);
    }
  };

  const buildLessonMenuItems = (lesson: Lesson, idx: number): PopoverMenuItem[] => {
    const done = completedLessonIds.has(lesson.id);
    const isFav = favoriteLessonIds.has(lesson.id);
    const qCount = lessonQuestionCounts.get(lesson.id) || 0;
    const hasPdf = Boolean(
      sanitizeExternalUrl(lesson.driveUrl) ||
        (lesson.chunkCount && lesson.chunkCount > 0) ||
        lesson.contentType === 'pdf'
    );
    const isCached = cachedOfflineIds.has(lesson.id);

    const studentItems: PopoverMenuItem[] = [];

    if (qCount > 0) {
      studentItems.push({
        id: 'practice',
        label: 'S’entraîner',
        icon: ClipboardCheck,
        onSelect: () => onPracticeLesson(lesson),
      });
    }

    studentItems.push(
      {
        id: 'complete',
        label: done ? 'Marquer comme non terminé' : 'Marquer comme terminé',
        icon: CheckCircle2,
        active: done,
        onSelect: () => void handleToggle(lesson.id, done),
      },
      {
        id: 'fav',
        label: isFav ? 'Retirer des favoris' : 'Ajouter aux favoris',
        icon: Star,
        active: isFav,
        onSelect: () => onToggleFavoriteLesson(lesson.id),
      }
    );

    if (reorderAllowed && filteredLessons.length > 1) {
      studentItems.push(
        {
          id: 'top',
          label: 'Placer en haut',
          icon: ArrowUpToLine,
          disabled: idx === 0,
          onSelect: () => onMoveLessonByStep(selectedModuleId, filteredLessons, lesson.id, 'top'),
        },
        {
          id: 'up',
          label: 'Déplacer vers le haut',
          icon: ArrowUp,
          disabled: idx === 0,
          onSelect: () => onMoveLessonByStep(selectedModuleId, filteredLessons, lesson.id, 'up'),
        },
        {
          id: 'down',
          label: 'Déplacer vers le bas',
          icon: ArrowDown,
          disabled: idx === filteredLessons.length - 1,
          onSelect: () => onMoveLessonByStep(selectedModuleId, filteredLessons, lesson.id, 'down'),
        }
      );
    }

    if (hasPdf && !isCached && studentItems.length < 7) {
      studentItems.push({
        id: 'offline',
        label: 'Télécharger hors ligne',
        icon: Download,
        onSelect: () => void handleDownloadOffline(lesson),
      });
    } else if (
      reorderAllowed &&
      hasCustomLessonOrderForModule(selectedModuleId) &&
      studentItems.length < 7
    ) {
      studentItems.push({
        id: 'reset-order',
        label: 'Réinitialiser l’ordre',
        icon: RotateCcw,
        onSelect: () => {
          onResetLessonsOrderForModule(selectedModuleId);
          onNotify?.('Ordre d’origine des leçons rétabli.');
        },
      });
    } else if (studentItems.length < 7) {
      studentItems.push({
        id: 'share',
        label: 'Partager la leçon',
        icon: Share2,
        onSelect: () => void handleShareLesson(lesson),
      });
    }

    const items: PopoverMenuItem[] = studentItems.slice(0, 7);

    // Role-gated Admin actions — strictly hidden for regular students
    if (isAdmin) {
      items.push(
        {
          id: 'admin-rename',
          label: 'Renommer la leçon',
          icon: Edit3,
          dividerBefore: true,
          onSelect: () => setLessonToRename(lesson),
        },
        {
          id: 'admin-move',
          label: 'Déplacer vers un module',
          icon: FolderInput,
          onSelect: () => setLessonToMove(lesson),
        },
        {
          id: 'admin-delete',
          label: 'Supprimer la leçon',
          icon: Trash2,
          destructive: true,
          dividerBefore: true,
          onSelect: () => setLessonToDelete(lesson),
        }
      );
    }

    return items;
  };

  // Bottom action footer placed INSIDE the scrollable PDF/summary flow at the end of the lesson
  const lessonEndFooter = activeLesson ? (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--outline-soft)] bg-[var(--surface)] p-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
      <button
        type="button"
        onClick={() => onPracticeLesson(activeLesson)}
        className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)] transition active:scale-[0.98]"
      >
        <ClipboardCheck className="h-4 w-4 shrink-0" />
        <span>Faire des exercices sur ce cours</span>
      </button>

      {nextLesson && (
        <button
          type="button"
          onClick={() => handleSelectLesson(nextLesson.id)}
          className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-4 text-sm font-semibold text-[var(--ink)] transition hover:border-[var(--primary)]"
        >
          <span className="max-w-[190px] truncate">Suivant : {nextLesson.title}</span>
          <ArrowRight className="h-4 w-4 shrink-0 text-[var(--primary)] rtl:rotate-180" />
        </button>
      )}
    </div>
  ) : null;

  return (
    <div className={mobileShowReader ? 'space-y-4' : 'space-y-4 mc-animate-in'}>
      {/* Mode Switcher: Créer Polycop A4 (PDF) vs Lire un cours */}
      {!mobileShowReader && (
        <div className="inline-flex w-full rounded-2xl border border-[var(--outline)]/70 bg-[var(--surface)] p-1 shadow-xs sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setPolycopMode('builder');
              setMobileShowReader(false);
            }}
            className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold transition sm:flex-initial ${
              polycopMode === 'builder'
                ? 'bg-[var(--primary)] text-[var(--on-primary)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Printer className="h-4 w-4 shrink-0" />
            <span>Créer Polycop A4</span>
          </button>
          <button
            type="button"
            onClick={() => setPolycopMode('reader')}
            className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold transition sm:flex-initial ${
              polycopMode === 'reader'
                ? 'bg-[var(--primary)] text-[var(--on-primary)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <FileText className="h-4 w-4 shrink-0" />
            <span>Lire un cours ({lessons.length})</span>
          </button>
        </div>
      )}

      {polycopMode === 'builder' ? (
        <PolycopA4Builder
          modules={modules}
          lessons={lessons}
          completedLessonIds={completedLessonIds}
        />
      ) : (
        <>
          {/* Header & Module Filter */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-editorial text-[26px] font-bold tracking-tight text-[var(--ink)] sm:text-3xl">
                Polycops & Résumés
              </h1>
              <p className="mt-0.5 text-sm text-[var(--muted)]">
                Touchez un cours pour l’ouvrir en plein écran de lecture.
              </p>
            </div>

            <div className="w-full sm:w-[290px]">
              <label htmlFor="polycop-module-filter" className="sr-only">
                Filtrer par module
              </label>
              <select
                id="polycop-module-filter"
                value={selectedModuleId || 'all'}
                onChange={(e) => {
                  onChangeModuleId(e.target.value);
                  setMobileShowReader(false);
                }}
                className="min-h-[46px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink)] outline-none transition focus:border-[var(--primary)]"
              >
                <option value="all">Tous les modules ({lessons.length})</option>
                {modules.map((m) => {
                  const count = lessons.filter(
                    (l) => l.moduleId === m.id || lessonMatchesModule(l, m)
                  ).length;
                  return (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.shortTitle || m.title} ({count})
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Split View on Desktop; Full-Viewport Immersive Reader on Mobile */}
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
            {/* Left Framed Lesson Cards */}
            <section className={`space-y-2.5 ${mobileShowReader ? 'hidden lg:block' : 'block'}`}>
              {/* Search + Favorites filter */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filtrer les cours…"
                    aria-label="Filtrer les cours"
                    className="min-h-[46px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--surface)] pe-8 ps-10 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none focus:border-[var(--primary)]"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      aria-label="Effacer le filtre"
                      className="absolute top-1/2 end-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--subtle)] hover:text-[var(--ink)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setFavoritesOnly((prev) => !prev)}
                  aria-pressed={favoritesOnly}
                  aria-label="Afficher uniquement les cours favoris"
                  className={`inline-flex min-h-[46px] shrink-0 items-center gap-1.5 rounded-2xl border px-3 text-xs font-bold transition whitespace-nowrap ${
                    favoritesOnly
                      ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold-ink)]'
                      : 'border-[var(--outline)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Star
                    className={`h-4 w-4 ${
                      favoritesOnly ? 'fill-current text-[var(--gold)]' : 'text-[var(--gold)]'
                    }`}
                  />
                  <span className="hidden sm:inline">Favoris</span>
                </button>
              </div>

              {/* First-time discreet gesture hint when inside a module */}
              {!reorderHintSeen && reorderAllowed && filteredLessons.length > 1 && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)] px-3 py-1.5 text-[11.5px] text-[var(--muted)]">
                  <span>Appui long pour réorganiser</span>
                  <button
                    type="button"
                    onClick={onDismissReorderHint}
                    aria-label="Fermer l’astuce"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--subtle)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              <div
                ref={lessonListScrollRef}
                className="max-h-[68dvh] space-y-2.5 overflow-y-auto pr-0.5 lg:max-h-[calc(100dvh-235px)]"
              >
                {filteredLessons.length === 0 ? (
                  <div className="mc-card rounded-2xl p-6 text-center text-sm text-[var(--subtle)]">
                    <p>
                      {favoritesOnly
                        ? 'Aucun cours favori dans cette vue.'
                        : lessons.length === 0
                        ? 'Aucune leçon chargée pour le moment.'
                        : 'Aucune leçon ne correspond à ce filtre.'}
                    </p>
                    {lessons.length > 0 && (selectedModuleId !== 'all' || favoritesOnly || search) && (
                      <button
                        type="button"
                        onClick={() => {
                          onChangeModuleId('all');
                          setSearch('');
                          setFavoritesOnly(false);
                        }}
                        className="mt-3 inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-xs font-semibold text-[var(--on-primary)]"
                      >
                        Afficher toutes les leçons ({lessons.length})
                      </button>
                    )}
                  </div>
                ) : (
                  filteredLessons.map((lesson, idx) => {
                    const selected = lesson.id === activeLessonId;
                    const done = completedLessonIds.has(lesson.id);
                    const isFav = favoriteLessonIds.has(lesson.id);
                    const lessonHasPdf = Boolean(
                      sanitizeExternalUrl(lesson.driveUrl) ||
                        (lesson.chunkCount && lesson.chunkCount > 0) ||
                        lesson.contentType === 'pdf'
                    );
                    const dragProps = getItemProps(lesson.id, idx);

                    return (
                      <div
                        key={lesson.id}
                        ref={dragProps.ref}
                        onPointerDown={dragProps.onPointerDown}
                        onContextMenu={dragProps.onContextMenu}
                        style={dragProps.style}
                        className={
                          dragProps.isDraggedItem
                            ? 'flex min-h-[72px] w-full items-center justify-center rounded-2xl border-2 border-dashed border-[var(--primary)]/40 bg-[var(--primary-soft)]/35'
                            : `mc-card relative flex min-h-[72px] w-full items-start gap-2 rounded-2xl p-3 select-none ${
                                selected
                                  ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                                  : isDragging
                                  ? ''
                                  : 'hover:border-[var(--gold)]'
                              }`
                        }
                      >
                        {!dragProps.isDraggedItem && (
                          <>
                            <button
                              type="button"
                              data-no-drag="true"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggle(lesson.id, done);
                              }}
                              disabled={togglingId === lesson.id}
                              aria-label={done ? 'Marquer comme non terminé' : 'Marquer comme terminé'}
                              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition active:scale-90"
                            >
                              {done ? (
                                <CheckCircle2 className="h-5 w-5 text-[var(--success)]" />
                              ) : (
                                <Circle className="h-5 w-5 text-[var(--outline)] hover:text-[var(--primary)]" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                if (shouldSuppressClick()) return;
                                handleSelectLesson(lesson.id);
                              }}
                              className="min-w-0 flex-1 text-start"
                            >
                              <div className="flex items-start gap-1.5">
                                <p className="min-w-0 flex-1 text-[14px] font-semibold leading-snug text-[var(--ink)]">
                                  {lesson.title}
                                </p>
                                {isFav && (
                                  <Star
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 fill-[var(--gold)] text-[var(--gold)]"
                                    aria-label="Cours favori"
                                  />
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[var(--subtle)]">
                                <span className="font-mono-num font-semibold text-[var(--primary)]">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="max-w-[145px] truncate">
                                  {lesson.moduleTitle || 'Module'}
                                </span>
                                {lessonHasPdf && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-bold text-[var(--gold-ink)] dark:text-[var(--gold)]">
                                      PDF
                                    </span>
                                  </>
                                )}
                                {lesson.pageCount ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">{lesson.pageCount} p.</span>
                                  </>
                                ) : null}
                              </div>
                            </button>

                            {/* Three-dot trigger in upper-end corner (44x44 hitbox) */}
                            <div className="-mt-1 -me-1 shrink-0">
                              <ActionPopoverMenu
                                menuId={`lesson_${lesson.id}`}
                                ariaLabel={`Actions pour ${lesson.title}`}
                                items={buildLessonMenuItems(lesson, idx)}
                              />
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Reading Pane */}
            <section
              className={
                mobileShowReader
                  ? 'fixed inset-0 z-[70] flex h-dvh w-screen flex-col bg-[var(--bg)] lg:static lg:z-auto lg:h-[calc(100dvh-150px)] lg:min-h-[600px] lg:w-auto lg:overflow-hidden lg:rounded-[22px] lg:border lg:border-[var(--outline-soft)] lg:bg-[var(--surface)] lg:shadow-sm'
                  : 'hidden lg:flex lg:h-[calc(100dvh-150px)] lg:min-h-[600px] lg:flex-col lg:overflow-hidden lg:rounded-[22px] lg:border lg:border-[var(--outline-soft)] lg:bg-[var(--surface)] lg:shadow-sm'
              }
            >
              {!activeLesson ? (
                <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                  <FileText className="h-10 w-10 text-[var(--outline)]" />
                  <p className="mt-3 font-display text-base font-semibold text-[var(--ink)]">
                    Sélectionnez un cours
                  </p>
                  <p className="mt-1 text-sm text-[var(--subtle)]">
                    Choisissez une leçon dans la liste pour la lire immédiatement.
                  </p>
                </div>
              ) : (
                <>
                  {/* Ultra-Slim Single-Line Reader Top Bar */}
                  <div
                    style={{
                      paddingTop: mobileShowReader ? 'max(6px, env(safe-area-inset-top))' : undefined,
                    }}
                    className="flex shrink-0 items-center gap-2 border-b border-[var(--outline-soft)] bg-[var(--surface)] px-2.5 py-2 sm:px-3.5"
                  >
                    <button
                      type="button"
                      onClick={() => setMobileShowReader(false)}
                      aria-label="Retour à la liste des cours"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-variant)]/80 text-[var(--primary)] transition active:scale-95 lg:hidden rtl:rotate-180"
                    >
                      <ArrowLeft className="h-5 w-5" />
                    </button>

                    <div className="min-w-0 flex-1 px-0.5">
                      <h2 className="truncate text-[14px] font-bold leading-tight text-[var(--ink)] sm:text-[15px]">
                        {activeLesson.title}
                      </h2>
                      <p className="truncate text-[11px] font-medium text-[var(--subtle)]">
                        {activeLesson.moduleTitle || 'IPS1'}
                        {activeLesson.pageCount ? ` · ${activeLesson.pageCount} p.` : ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleFavoriteLesson(activeLesson.id)}
                      aria-label={
                        favoriteLessonIds.has(activeLesson.id)
                          ? 'Retirer des favoris'
                          : 'Ajouter aux favoris'
                      }
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition active:scale-95 ${
                        favoriteLessonIds.has(activeLesson.id)
                          ? 'border-[var(--gold)]/60 bg-[var(--gold-soft)] text-[var(--gold)]'
                          : 'border-[var(--outline)]/70 bg-[var(--bg)] text-[var(--muted)]'
                      }`}
                    >
                      <Star
                        className={`h-4 w-4 ${
                          favoriteLessonIds.has(activeLesson.id) ? 'fill-current' : ''
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggle(activeLesson.id, activeIsDone)}
                      disabled={togglingId === activeLesson.id}
                      aria-label={activeIsDone ? 'Marquer comme non terminé' : 'Marquer comme terminé'}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition active:scale-95 ${
                        activeIsDone
                          ? 'border-[var(--success)]/45 bg-[var(--success-soft)] text-[var(--success)]'
                          : 'border-[var(--outline)]/70 bg-[var(--bg)] text-[var(--muted)]'
                      }`}
                    >
                      <CheckCircle2 className="h-4.5 w-4.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onPracticeLesson(activeLesson)}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--primary)] px-2.5 text-xs font-bold text-[var(--on-primary)] transition active:scale-95 whitespace-nowrap sm:px-3"
                    >
                      <ClipboardCheck className="h-4 w-4 shrink-0" />
                      <span>QCM</span>
                    </button>

                    {(hasPdfAvailable || hasSummary) && (
                      <button
                        type="button"
                        onClick={() => setFocusFullscreen(true)}
                        aria-label="Ouvrir en mode plein écran Focus"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--outline)]/70 bg-[var(--bg)] text-[var(--ink)] transition active:scale-95"
                      >
                        <Maximize2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {hasPdfAvailable && hasSummary && (
                    <div className="flex shrink-0 items-center gap-1 border-b border-[var(--outline-soft)] bg-[var(--surface)] px-3 py-1.5">
                      <button
                        type="button"
                        onClick={() => setReaderTab('pdf')}
                        className={`min-h-[32px] rounded-lg px-3 text-xs font-bold transition ${
                          readerTab === 'pdf'
                            ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                            : 'text-[var(--subtle)] hover:text-[var(--ink)]'
                        }`}
                      >
                        PDF intégré
                      </button>
                      <button
                        type="button"
                        onClick={() => setReaderTab('summary')}
                        className={`min-h-[32px] rounded-lg px-3 text-xs font-bold transition ${
                          readerTab === 'summary'
                            ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                            : 'text-[var(--subtle)] hover:text-[var(--ink)]'
                        }`}
                      >
                        Résumé
                      </button>
                    </div>
                  )}

                  {/* Edge-to-Edge Scrollable Lesson Reading Area */}
                  <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
                    {readerTab === 'pdf' && hasPdfAvailable ? (
                      pdfLoading ? (
                        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
                          <p className="text-sm font-semibold text-[var(--ink)]">
                            Ouverture du PDF intégré…
                          </p>
                          <p className="text-xs text-[var(--subtle)]">
                            Enregistrement sur votre téléphone pour une lecture hors ligne instantanée.
                          </p>
                        </div>
                      ) : pdfBytes ? (
                        <PdfReader
                          data={pdfBytes}
                          title={activeLesson.title}
                          fileName={activeLesson.fileName}
                          fullscreen={focusFullscreen}
                          onFullscreenChange={setFocusFullscreen}
                          footerSlot={lessonEndFooter}
                        />
                      ) : safeDriveUrl ? (
                        <PdfReader
                          url={safeDriveUrl}
                          title={activeLesson.title}
                          fileName={activeLesson.fileName}
                          fullscreen={focusFullscreen}
                          onFullscreenChange={setFocusFullscreen}
                          footerSlot={lessonEndFooter}
                        />
                      ) : (
                        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
                          <FileText className="h-9 w-9 text-[var(--outline)]" />
                          <p className="mt-2.5 text-sm font-semibold text-[var(--ink)]">
                            {pdfError || 'PDF indisponible pour ce cours.'}
                          </p>
                          {isAdmin && pdfDebug && (
                            <p className="mt-3 max-w-md break-words rounded-xl bg-[var(--surface-variant)]/70 px-3 py-2 font-mono-num text-[11px] text-[var(--muted)]">
                              Info Admin : {pdfDebug}
                            </p>
                          )}
                          {lessonEndFooter && (
                            <div className="mt-5 w-full max-w-md">{lessonEndFooter}</div>
                          )}
                        </div>
                      )
                    ) : hasSummary ? (
                      <>
                        <div
                          className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
                          style={{ WebkitOverflowScrolling: 'touch' }}
                        >
                          <div className="mx-auto max-w-[760px] space-y-6 pb-8">
                            <SafeMarkdown text={activeLesson.summaryText} />
                            {lessonEndFooter}
                          </div>
                        </div>
                        {focusFullscreen &&
                          typeof document !== 'undefined' &&
                          createPortal(
                            <div
                              className="fixed inset-0 z-[120] flex h-dvh w-screen flex-col bg-[var(--bg)] text-[var(--ink)]"
                              role="dialog"
                              aria-modal="true"
                              aria-label={`Mode Focus — ${activeLesson.title}`}
                            >
                              <button
                                type="button"
                                onClick={() => setFocusFullscreen(false)}
                                aria-label="Quitter le mode Focus"
                                style={{ top: 'max(12px, env(safe-area-inset-top))' }}
                                className="fixed end-3 z-30 inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--outline)]/60 bg-[var(--surface)]/92 px-3.5 text-xs font-bold text-[var(--ink)] shadow-xl backdrop-blur-md transition active:scale-95"
                              >
                                <X className="h-4 w-4" />
                                <span>Quitter</span>
                              </button>
                              <div
                                className="h-full w-full overflow-y-auto overscroll-contain px-4 pt-12 pb-10 sm:px-8"
                                style={{ WebkitOverflowScrolling: 'touch' }}
                              >
                                <div className="mx-auto max-w-[760px] space-y-6">
                                  <SafeMarkdown text={activeLesson.summaryText} />
                                  {lessonEndFooter}
                                </div>
                              </div>
                            </div>,
                            document.body
                          )}
                      </>
                    ) : (
                      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
                        <FileText className="h-9 w-9 text-[var(--outline)]" />
                        <p className="mt-2.5 text-sm font-semibold text-[var(--ink)]">
                          Contenu indisponible pour ce cours
                        </p>
                        <p className="mt-1 text-xs text-[var(--subtle)]">
                          Vous pouvez tout de même vous entraîner avec les exercices QCM.
                        </p>
                        {lessonEndFooter && (
                          <div className="mt-5 w-full max-w-md">{lessonEndFooter}</div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        </>
      )}

      {/* Floating Level-2 Elevated Lesson Card While Dragging */}
      {isDragging &&
        draggingItem &&
        floatingOverlayStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={floatingOverlayStyle}
            className="elevation-2 flex items-center gap-2.5 rounded-2xl p-3"
          >
            <CheckCircle2
              className={`h-5 w-5 shrink-0 ${
                completedLessonIds.has(draggingItem.id)
                  ? 'text-[var(--success)]'
                  : 'text-[var(--outline)]'
              }`}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-[var(--ink)]">
                {draggingItem.title}
              </p>
              <p className="truncate text-[11.5px] text-[var(--subtle)]">
                {draggingItem.moduleTitle || 'Module'}
              </p>
            </div>
          </div>,
          document.body
        )}

      {/* Admin-Only Rename, Move Module & Destructive Confirmation Modals */}
      {isAdmin && (
        <>
          <RenameDialog
            open={Boolean(lessonToRename)}
            title="Renommer la leçon"
            label="Nouveau titre de la leçon"
            initialValue={lessonToRename?.title || ''}
            busy={adminBusy}
            onCancel={() => setLessonToRename(null)}
            onSave={(nextTitle) => void handleAdminRenameLesson(nextTitle)}
          />

          <MoveModuleDialog
            open={Boolean(lessonToMove)}
            lessonTitle={lessonToMove?.title || ''}
            currentModuleId={lessonToMove?.moduleId || ''}
            modules={modules}
            busy={adminBusy}
            onCancel={() => setLessonToMove(null)}
            onSelectModule={(mod) => void handleAdminMoveLesson(mod)}
          />

          <ConfirmDialog
            open={Boolean(lessonToDelete)}
            title="Supprimer cette leçon ?"
            subject={lessonToDelete?.title}
            consequence="et ses fichiers PDF seront supprimés définitivement pour tous les étudiants."
            safeLabel="Annuler"
            confirmLabel="Supprimer la leçon"
            intent="destructive"
            busy={adminBusy}
            onCancel={() => setLessonToDelete(null)}
            onConfirm={() => void handleAdminDeleteLesson()}
          />
        </>
      )}
    </div>
  );
};
