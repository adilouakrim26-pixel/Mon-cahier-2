import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Download,
  Edit3,
  FileText,
  FolderInput,
  List,
  Maximize2,
  RotateCcw,
  Search,
  Share2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { AttemptRecord, CourseModule, Lesson } from '../types';
import { lessonMatchesModule } from '../lib/firestoreData';
import { loadLessonPdfBytes } from '../lib/pdfChunks';
import { cacheLessonForOffline, shareLesson } from '../lib/lessonActions';
import { isLessonOfflineReady, lessonHasPdfSource } from '../lib/offlineStatus';
import { formatMoroccanGrade, sanitizeExternalUrl } from '../lib/sanitize';
import {
  estimateLessonBytes,
  formatBytesCompact,
  type LessonPageProgress,
  type ReaderPrefs,
} from '../lib/studentState';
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
import { extractMarkdownHeadings, SafeMarkdown } from './SafeMarkdown';
import { PdfReader } from './PdfReader';
import { InstallMotionIcon, TriSpinLoader, VerifyCheckIcon } from './MicroMotions';

interface CourseReaderViewProps {
  modules: CourseModule[];
  lessons: Lesson[];
  completedLessonIds: Set<string>;
  cachedOfflineIds: Set<string>;
  selectedModuleId: string;
  isAdmin?: boolean;
  initialLessonId?: string | null;
  openReaderOnMount?: boolean;
  lessonQuestionCounts: Map<string, number>;
  lessonQuestionIdsMap?: Map<string, string[]>;
  attempts?: AttemptRecord[];
  seenCounts?: Record<string, number>;
  lessonPages?: Record<string, LessonPageProgress>;
  onLessonPageChange?: (
    lessonId: string,
    page: number,
    numPages: number,
    lastTab?: 'pdf' | 'summary'
  ) => void;
  readerPrefs?: ReaderPrefs;
  onReaderPrefsChange?: (prefs: ReaderPrefs) => void;
  isPageBookmarked?: (lessonId: string, page: number) => boolean;
  onTogglePageBookmark?: (lesson: Lesson, page: number) => void;
  onDownloadModuleOffline?: (moduleId: string) => void;
  moduleDownloadState?: {
    moduleId: string;
    done: number;
    total: number;
    failed: number;
    running: boolean;
  } | null;
  onCancelModuleDownload?: () => void;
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
  onDismissReorderHint: () => void;
  onConsumeInitialLesson?: () => void;
  onLessonOpen?: (lessonId: string) => void;
  onChangeModuleId: (moduleId: string) => void;
  onBackToModules: () => void;
  onToggleComplete: (lessonId: string, markDone: boolean) => Promise<void>;
  onPracticeLesson: (lesson: Lesson) => void;
  onQuickPracticeLesson?: (lesson: Lesson) => void;
  onBackToQuiz?: () => void;
  backToQuizLabel?: string;
  onRefreshData?: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

export const CourseReaderView: React.FC<CourseReaderViewProps> = ({
  modules,
  lessons,
  completedLessonIds,
  cachedOfflineIds,
  selectedModuleId,
  isAdmin = false,
  initialLessonId,
  openReaderOnMount = false,
  lessonQuestionCounts,
  lessonQuestionIdsMap,
  attempts = [],
  seenCounts = {},
  lessonPages = {},
  onLessonPageChange,
  readerPrefs,
  onReaderPrefsChange,
  isPageBookmarked,
  onTogglePageBookmark,
  onDownloadModuleOffline,
  moduleDownloadState = null,
  onCancelModuleDownload,
  reorderHintSeen,
  hasCustomLessonOrderForModule,
  applyLessonOrder,
  onCommitLessonOrder,
  onMoveLessonByStep,
  onResetLessonsOrderForModule,
  onDismissReorderHint,
  onConsumeInitialLesson,
  onLessonOpen,
  onChangeModuleId,
  onBackToModules,
  onToggleComplete,
  onPracticeLesson,
  onQuickPracticeLesson,
  onBackToQuiz,
  backToQuizLabel,
  onRefreshData,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [activeLessonId, setActiveLessonId] = useState<string | null>(initialLessonId || null);
  const [mobileShowReader, setMobileShowReader] = useState(
    Boolean(openReaderOnMount && initialLessonId)
  );
  const [readerTab, setReaderTab] = useState<'summary' | 'pdf'>('pdf');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [justToggledId, setJustToggledId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [justDownloadedId, setJustDownloadedId] = useState<string | null>(null);
  const [focusFullscreen, setFocusFullscreen] = useState(false);
  const [summaryTocOpen, setSummaryTocOpen] = useState(false);
  const [summarySearchOpen, setSummarySearchOpen] = useState(false);
  const [summarySearch, setSummarySearch] = useState('');
  const [summaryHitIndex, setSummaryHitIndex] = useState(0);
  const [summaryHitCount, setSummaryHitCount] = useState(0);

  // Admin modal states (rendered strictly when isAdmin === true)
  const [lessonToRename, setLessonToRename] = useState<Lesson | null>(null);
  const [lessonToMove, setLessonToMove] = useState<Lesson | null>(null);
  const [lessonToDelete, setLessonToDelete] = useState<Lesson | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);

  // Chunked PDF state (cached in IndexedDB for instant offline reads)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfDebug, setPdfDebug] = useState<string | undefined>(undefined);

  const lessonListScrollRef = useRef<HTMLDivElement | null>(null);
  const summaryScrollRef = useRef<HTMLDivElement | null>(null);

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
    setActiveLessonId(initialLessonId);
    if (openReaderOnMount) setMobileShowReader(true);
    onLessonOpen?.(initialLessonId);
    onConsumeInitialLesson?.();
  }, [initialLessonId, openReaderOnMount, onConsumeInitialLesson, onLessonOpen]);

  const selectedModule = useMemo(
    () => modules.find((m) => m.id === selectedModuleId) || null,
    [modules, selectedModuleId]
  );

  const isInsideSingleModule = Boolean(selectedModuleId && selectedModuleId !== 'all');
  const reorderAllowed = isInsideSingleModule && !search.trim();

  const filteredLessons = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = lessons.filter((lesson) => {
      if (isInsideSingleModule) {
        const matchesDirect = lesson.moduleId === selectedModuleId;
        const matchesSmart = selectedModule ? lessonMatchesModule(lesson, selectedModule) : false;
        if (!matchesDirect && !matchesSmart) return false;
      }
      if (!q) return true;
      const haystack = [lesson.title, lesson.moduleTitle, lesson.fileName, ...lesson.keywords]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    if (isInsideSingleModule) {
      list = applyLessonOrder(selectedModuleId, list);
    }

    return list;
  }, [
    lessons,
    selectedModuleId,
    selectedModule,
    isInsideSingleModule,
    search,
    applyLessonOrder,
  ]);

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

  const lastAttemptByLesson = useMemo(() => {
    const m = new Map<string, AttemptRecord>();
    for (const att of attempts) {
      if (att.lessonId && !m.has(att.lessonId)) m.set(att.lessonId, att);
    }
    return m;
  }, [attempts]);

  const moduleDownloadableBytes = useMemo(() => {
    if (!isInsideSingleModule) return 0;
    return filteredLessons
      .filter((l) => lessonHasPdfSource(l) && !cachedOfflineIds.has(l.id))
      .reduce((sum, l) => sum + estimateLessonBytes(l), 0);
  }, [isInsideSingleModule, filteredLessons, cachedOfflineIds]);

  const moduleMissingOfflineCount = useMemo(() => {
    if (!isInsideSingleModule) return 0;
    return filteredLessons.filter((l) => lessonHasPdfSource(l) && !cachedOfflineIds.has(l.id)).length;
  }, [isInsideSingleModule, filteredLessons, cachedOfflineIds]);

  const activeIsDone = activeLesson ? completedLessonIds.has(activeLesson.id) : false;
  const activeOfflineReady = activeLesson
    ? isLessonOfflineReady(activeLesson, cachedOfflineIds)
    : false;
  const activePageProgress = activeLesson ? lessonPages[activeLesson.id] : undefined;
  const activeQuestionCount = activeLesson ? lessonQuestionCounts.get(activeLesson.id) || 0 : 0;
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
  const summaryHeadings = useMemo(
    () => extractMarkdownHeadings(activeLesson?.summaryText),
    [activeLesson?.summaryText]
  );

  // Restore last opened tab (PDF vs Résumé) when switching lessons, and clear summary tools
  useEffect(() => {
    if (!activeLesson) return;
    setSummaryTocOpen(false);
    setSummarySearchOpen(false);
    setSummarySearch('');
    setSummaryHitIndex(0);
    setSummaryHitCount(0);

    const savedTab = lessonPages[activeLesson.id]?.lastTab;
    if (savedTab === 'summary' && hasSummary) {
      setReaderTab('summary');
    } else if (savedTab === 'pdf' && hasPdfAvailable) {
      setReaderTab('pdf');
    } else if (hasPdfAvailable && (!hasSummary || activeLesson.contentType === 'pdf')) {
      setReaderTab('pdf');
    } else if (hasSummary) {
      setReaderTab('summary');
    } else {
      setReaderTab('pdf');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLesson?.id, hasPdfAvailable, hasSummary, activeLesson?.contentType]);

  // Count and jump between highlighted summary search hits
  useEffect(() => {
    if (readerTab !== 'summary' && hasPdfAvailable) return;
    const container = summaryScrollRef.current;
    if (!container) return;
    const q = summarySearch.trim();
    if (q.length < 2) {
      setSummaryHitCount(0);
      setSummaryHitIndex(0);
      return;
    }
    const hits = Array.from(container.querySelectorAll('[data-search-hit="true"]')) as HTMLElement[];
    setSummaryHitCount(hits.length);
    if (hits.length > 0) {
      const clamped = Math.min(summaryHitIndex, hits.length - 1);
      if (clamped !== summaryHitIndex) setSummaryHitIndex(clamped);
      hits[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      setSummaryHitIndex(0);
    }
  }, [summarySearch, summaryHitIndex, readerTab, hasPdfAvailable, activeLesson?.id]);

  const handleSelectReaderTab = (nextTab: 'pdf' | 'summary') => {
    setReaderTab(nextTab);
    if (activeLesson) {
      const prev = lessonPages[activeLesson.id];
      onLessonPageChange?.(
        activeLesson.id,
        prev?.page || 1,
        prev?.numPages || activeLesson.pageCount || 1,
        nextTab
      );
    }
  };

  const jumpSummaryHit = (delta: number) => {
    const container = summaryScrollRef.current;
    if (!container) return;
    const hits = Array.from(container.querySelectorAll('[data-search-hit="true"]')) as HTMLElement[];
    if (hits.length === 0) return;
    const nextIdx = (summaryHitIndex + delta + hits.length) % hits.length;
    setSummaryHitIndex(nextIdx);
    hits[nextIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const scrollToHeading = (headingId: string) => {
    const container = summaryScrollRef.current;
    const el = container?.querySelector(`#${CSS.escape(headingId)}`) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setSummaryTocOpen(false);
  };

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
      if (!currentlyDone) {
        setJustToggledId(lessonId);
        window.setTimeout(() => {
          setJustToggledId((prev) => (prev === lessonId ? null : prev));
        }, 900);
      }
    } finally {
      setTogglingId(null);
    }
  };

  const handleDownloadOffline = async (lesson: Lesson) => {
    setDownloadingId(lesson.id);
    onNotify?.('Téléchargement hors ligne en cours…');
    try {
      const res = await cacheLessonForOffline(lesson);
      if (res.ok) {
        setJustDownloadedId(lesson.id);
        window.setTimeout(() => {
          setJustDownloadedId((prev) => (prev === lesson.id ? null : prev));
        }, 1200);
      }
      onNotify?.(res.message);
    } finally {
      setDownloadingId(null);
    }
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
      onNotify?.(`Leçon déplacée vers ${targetMod.title}.`);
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
    const qCount = lessonQuestionCounts.get(lesson.id) || 0;
    const hasPdf = lessonHasPdfSource(lesson);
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

    studentItems.push({
      id: 'complete',
      label: done ? 'Marquer comme non terminé' : 'Marquer comme terminé',
      icon: CheckCircle2,
      active: done,
      onSelect: () => void handleToggle(lesson.id, done),
    });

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

  const lessonEndFooter = activeLesson ? (
    <div className="mc-card flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() =>
            onQuickPracticeLesson && activeQuestionCount > 0
              ? onQuickPracticeLesson(activeLesson)
              : onPracticeLesson(activeLesson)
          }
          className="mc-btn-primary flex-1 sm:flex-none"
        >
          <ClipboardCheck className="h-4 w-4 shrink-0" strokeWidth={1.8} />
          <span>Faire des exercices sur ce cours</span>
        </button>
        {onQuickPracticeLesson && activeQuestionCount > 0 && (
          <button
            type="button"
            onClick={() => onPracticeLesson(activeLesson)}
            aria-label="Configurer la série d’exercices"
            title="Configurer"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-[var(--outline)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] active:scale-95"
          >
            <SlidersHorizontal className="h-4 w-4" strokeWidth={1.8} />
          </button>
        )}
      </div>

      {nextLesson && (
        <button
          type="button"
          onClick={() => handleSelectLesson(nextLesson.id)}
          className="mc-btn-secondary"
        >
          <span className="max-w-[190px] truncate">Suivant : {nextLesson.title}</span>
          <ArrowRight className="h-4 w-4 shrink-0 text-[var(--cours)] rtl:rotate-180" strokeWidth={1.8} />
        </button>
      )}
    </div>
  ) : null;

  return (
    <div className={mobileShowReader ? 'space-y-4' : 'space-y-4 mc-animate-in'}>
      {/* Header & Back to Modules + Module Filter */}
      {!mobileShowReader && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <button
              type="button"
              onClick={onBackToModules}
              className="mb-2 inline-flex items-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--cours)] transition hover:bg-[var(--cours-soft)] active:scale-95"
            >
              <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" strokeWidth={1.8} />
              <span>Retour aux modules</span>
            </button>
            <h1 className="font-editorial text-[26px] font-bold leading-tight text-[var(--ink)] sm:text-[32px]">
              {selectedModule ? selectedModule.title : 'Lecture des cours'}
            </h1>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Touchez un cours pour le lire. Cochez « Terminé » une fois la lecture finie.
            </p>
          </div>

          <div className="w-full sm:w-[290px]">
            <label htmlFor="cours-module-filter" className="sr-only">
              Filtrer par module
            </label>
            <select
              id="cours-module-filter"
              value={selectedModuleId || 'all'}
              onChange={(e) => {
                onChangeModuleId(e.target.value);
                setMobileShowReader(false);
              }}
              className="min-h-[44px] w-full rounded-[14px] border border-[var(--outline)] bg-[var(--surface)] px-3.5 text-sm font-medium text-[var(--ink)] outline-none transition focus:border-[var(--cours)]"
            >
              <option value="all">Tous les modules ({lessons.length})</option>
              {modules.map((m) => {
                const count = lessons.filter(
                  (l) => l.moduleId === m.id || lessonMatchesModule(l, m)
                ).length;
                return (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.title} ({count})
                  </option>
                );
              })}
            </select>
          </div>
        </div>
      )}

      {/* Split View on Desktop; Full-Viewport Immersive Reader on Mobile */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Left Framed Lesson Cards */}
        <section className={`space-y-2.5 ${mobileShowReader ? 'hidden lg:block' : 'block'}`}>
          <div className="relative">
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
              className="min-h-[44px] w-full rounded-[14px] border border-[var(--outline)] bg-[var(--surface)] pe-8 ps-10 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none transition focus:border-[var(--cours)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Effacer le filtre"
                className="absolute top-1/2 end-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--subtle)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.8} />
              </button>
            )}
          </div>

          {isInsideSingleModule && onDownloadModuleOffline && (moduleMissingOfflineCount > 0 || (moduleDownloadState && moduleDownloadState.moduleId === selectedModuleId)) && (
            <div className="mc-card flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs">
              {moduleDownloadState && moduleDownloadState.moduleId === selectedModuleId ? (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[var(--ink)]">
                      {moduleDownloadState.running
                        ? `Téléchargement : ${moduleDownloadState.done}/${moduleDownloadState.total}`
                        : moduleDownloadState.failed > 0
                        ? `${moduleDownloadState.failed} cours non téléchargé(s)`
                        : `Prêt hors ligne (${moduleDownloadState.done}/${moduleDownloadState.total})`}
                    </p>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
                      <div
                        className="h-full rounded-full bg-[var(--primary)] transition-all"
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
                      className="rounded-lg border border-[var(--outline)] px-2.5 py-1 text-[11px] font-semibold text-[var(--muted)]"
                    >
                      Annuler
                    </button>
                  ) : moduleDownloadState.failed > 0 ? (
                    <button
                      type="button"
                      onClick={() => onDownloadModuleOffline(selectedModuleId)}
                      className="rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--primary)]"
                    >
                      Réessayer
                    </button>
                  ) : null}
                </>
              ) : (
                <>
                  <span className="text-[var(--muted)]">
                    <strong className="font-semibold text-[var(--ink)]">{moduleMissingOfflineCount}</strong>{' '}
                    PDF à enregistrer (~{formatBytesCompact(moduleDownloadableBytes)})
                  </span>
                  <button
                    type="button"
                    onClick={() => onDownloadModuleOffline(selectedModuleId)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--primary-soft)] px-3 py-1.5 text-[11px] font-bold text-[var(--primary)] active:scale-95"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Tout télécharger</span>
                  </button>
                </>
              )}
            </div>
          )}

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
            className="max-h-[68dvh] space-y-2.5 overflow-y-auto pr-0.5 pb-28 lg:max-h-[calc(100dvh-235px)] lg:pb-4"
          >
            {filteredLessons.length === 0 ? (
              <div className="mc-card rounded-2xl p-6 text-center text-sm text-[var(--subtle)]">
                <p>
                  {lessons.length === 0
                    ? 'Aucun cours disponible pour le moment.'
                    : 'Aucun cours ne correspond à ce filtre.'}
                </p>
                {lessons.length > 0 && (selectedModuleId !== 'all' || search) && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeModuleId('all');
                      setSearch('');
                    }}
                    className="mt-3 inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-xs font-semibold text-[var(--on-primary)]"
                  >
                    Afficher tous les cours ({lessons.length})
                  </button>
                )}
              </div>
            ) : (
              filteredLessons.map((lesson, idx) => {
                const selected = lesson.id === activeLessonId;
                const done = completedLessonIds.has(lesson.id);
                const lessonHasPdf = lessonHasPdfSource(lesson);
                const offlineReady = isLessonOfflineReady(lesson, cachedOfflineIds);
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
                        ? 'flex min-h-[72px] w-full items-center justify-center rounded-[14px] border-2 border-dashed border-[var(--cours)]/40 bg-[var(--cours-soft)]/35'
                        : `relative flex min-h-[70px] w-full items-start gap-2 rounded-[14px] border p-3 select-none transition-colors ${
                            selected
                              ? 'border-[var(--cours)]/55 border-s-[3px] border-s-[var(--cours)] bg-[var(--cours-soft)]/60'
                              : isDragging
                              ? 'border-[var(--outline)] bg-[var(--surface)]'
                              : 'border-[var(--outline)] bg-[var(--surface)] hover:bg-[var(--surface-warm)]'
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
                          aria-label={
                            done
                              ? `Marquer ${lesson.title} comme non terminé`
                              : `Marquer ${lesson.title} comme terminé`
                          }
                          title={done ? 'Terminé (toucher pour annuler)' : 'Marquer comme terminé'}
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition active:scale-90"
                        >
                          <VerifyCheckIcon
                            size={20}
                            done={done}
                            animate={justToggledId === lesson.id}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (shouldSuppressClick()) return;
                            handleSelectLesson(lesson.id);
                          }}
                          className="min-w-0 flex-1 text-start"
                        >
                          <p className="text-[14px] font-semibold leading-snug text-[var(--ink)]">
                            {lesson.title}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[var(--subtle)]">
                            {(() => {
                              const lastAtt = lastAttemptByLesson.get(lesson.id);
                              const totalQ = lessonQuestionCounts.get(lesson.id) || 0;
                              const qIds = lessonQuestionIdsMap?.get(lesson.id) || [];
                              const seenQ = qIds.reduce((n, id) => n + (seenCounts[id] ? 1 : 0), 0);
                              const statusLabel = lastAtt
                                ? `Dernière note ${formatMoroccanGrade(lastAtt.score, lastAtt.total)}`
                                : done
                                ? 'Lu'
                                : 'Pas commencé';
                              const statusClass = lastAtt
                                ? 'font-semibold text-[var(--primary)]'
                                : done
                                ? 'font-semibold text-[var(--success)]'
                                : 'text-[var(--subtle)]';
                              return (
                                <>
                                  <span className="font-mono-num font-semibold text-[var(--primary)]">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className={statusClass}>{statusLabel}</span>
                                  {totalQ > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono-num tabular-nums">
                                        Vu {seenQ}/{totalQ} Q
                                      </span>
                                    </>
                                  )}
                                  {lesson.pageCount ? (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="tabular-nums">{lesson.pageCount} p.</span>
                                    </>
                                  ) : null}
                                  {offlineReady && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-medium text-[var(--success)]">
                                        Hors ligne
                                      </span>
                                    </>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </button>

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
              ? 'fixed inset-0 z-[70] flex h-dvh w-screen flex-col bg-[var(--bg)] lg:static lg:z-auto lg:h-[calc(100dvh-150px)] lg:min-h-[600px] lg:w-auto lg:overflow-hidden lg:rounded-[18px] lg:border lg:border-[var(--outline)] lg:bg-[var(--surface)]'
              : 'hidden lg:flex lg:h-[calc(100dvh-150px)] lg:min-h-[600px] lg:flex-col lg:overflow-hidden lg:rounded-[18px] lg:border lg:border-[var(--outline)] lg:bg-[var(--surface)]'
          }
        >
          {!activeLesson ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <FileText className="h-9 w-9 text-[var(--outline)]" strokeWidth={1.6} />
              <p className="mt-3 font-editorial text-lg font-semibold text-[var(--ink)]">
                Sélectionnez un cours
              </p>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Choisissez un cours dans la liste pour le lire immédiatement.
              </p>
            </div>
          ) : (
            <>
              {/* Optional seamless return-to-quiz bar when opened from an explanation */}
              {onBackToQuiz && (
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--exercices)]/25 bg-[var(--exercices-soft)] px-3 py-2 text-xs">
                  <button
                    type="button"
                    onClick={onBackToQuiz}
                    className="inline-flex items-center gap-1.5 font-bold text-[var(--exercices)] hover:underline"
                  >
                    <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" strokeWidth={2} />
                    <span>{backToQuizLabel || 'Revenir au quiz'}</span>
                  </button>
                  <span className="hidden text-[11px] font-medium text-[var(--muted)] sm:inline">
                    Vos réponses sont conservées
                  </span>
                </div>
              )}

              {/* Calm Warm Paper Reader Top Bar */}
              <div
                style={{
                  paddingTop: mobileShowReader && !onBackToQuiz ? 'max(6px, env(safe-area-inset-top))' : undefined,
                }}
                className="flex shrink-0 items-center gap-1.5 border-b border-[var(--outline)] bg-[var(--surface-warm)] px-2.5 py-2 sm:gap-2 sm:px-3.5"
              >
                <button
                  type="button"
                  onClick={() => setMobileShowReader(false)}
                  aria-label="Fermer le lecteur"
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-[10px] border border-[var(--outline)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--cours)] transition active:scale-95 lg:hidden"
                >
                  <X className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                  <span>Fermer</span>
                </button>

                <div className="min-w-0 flex-1 px-0.5">
                  <h2 className="line-clamp-2 text-[14px] font-semibold leading-tight text-[var(--ink)] sm:text-[15px]">
                    {activeLesson.title}
                  </h2>
                  <p className="flex flex-wrap items-center gap-x-1.5 truncate text-[11px] font-medium text-[var(--subtle)]">
                    <span>{activeLesson.moduleTitle || 'IPS1'}</span>
                    {activeLesson.pageCount ? (
                      <span>· {activeLesson.pageCount} p.</span>
                    ) : null}
                    {activePageProgress && activePageProgress.pagesViewed && activePageProgress.pagesViewed.length > 0 && (
                      <span className="tabular-nums text-[var(--muted)]">
                        · {activePageProgress.pagesViewed.length}/{activePageProgress.numPages} lues
                      </span>
                    )}
                    {activeOfflineReady && (
                      <span className="font-semibold text-[var(--success)]">· Hors ligne ✓</span>
                    )}
                  </p>
                </div>

                {hasPdfAvailable && !cachedOfflineIds.has(activeLesson.id) && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadOffline(activeLesson)}
                    disabled={downloadingId === activeLesson.id}
                    aria-label="Enregistrer ce cours hors ligne"
                    title="Enregistrer hors ligne"
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border border-[var(--outline)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--ink)] transition active:scale-95 disabled:opacity-60"
                  >
                    <InstallMotionIcon
                      size={16}
                      status={
                        downloadingId === activeLesson.id
                          ? 'downloading'
                          : justDownloadedId === activeLesson.id
                          ? 'done'
                          : 'idle'
                      }
                      animateDone={justDownloadedId === activeLesson.id}
                    />
                    <span className="hidden sm:inline">Hors ligne</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleToggle(activeLesson.id, activeIsDone)}
                  disabled={togglingId === activeLesson.id}
                  aria-label={activeIsDone ? 'Marquer comme non terminé' : 'Marquer comme terminé'}
                  title={activeIsDone ? 'Cours terminé' : 'Marquer comme terminé'}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border px-2.5 text-xs font-semibold transition active:scale-95 ${
                    activeIsDone
                      ? 'border-[var(--success)]/45 bg-[var(--success-soft)] text-[var(--success)]'
                      : 'border-[var(--outline)] bg-[var(--surface)] text-[var(--muted)]'
                  }`}
                >
                  <VerifyCheckIcon
                    size={16}
                    done={activeIsDone}
                    animate={justToggledId === activeLesson.id}
                  />
                  <span className="hidden sm:inline">
                    {activeIsDone ? 'Terminé' : 'À terminer'}
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onQuickPracticeLesson && activeQuestionCount > 0
                        ? onQuickPracticeLesson(activeLesson)
                        : onPracticeLesson(activeLesson)
                    }
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] bg-[var(--cours)] px-2.5 text-xs font-semibold text-white transition active:scale-95 whitespace-nowrap sm:px-3 dark:text-[#0E1511]"
                  >
                    <ClipboardCheck className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                    <span>Exercices</span>
                  </button>
                  {onQuickPracticeLesson && activeQuestionCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onPracticeLesson(activeLesson)}
                      aria-label="Configurer la série"
                      title="Configurer le nombre ou le format"
                      className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--outline)] bg-[var(--surface)] text-[var(--muted)] transition hover:text-[var(--ink)] active:scale-95 sm:inline-flex"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.8} />
                    </button>
                  )}
                </div>

                {(hasPdfAvailable || hasSummary) && (
                  <button
                    type="button"
                    onClick={() => setFocusFullscreen(true)}
                    aria-label="Plein écran"
                    title="Plein écran"
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border border-[var(--outline)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--ink)] transition active:scale-95"
                  >
                    <Maximize2 className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                    <span className="hidden sm:inline">Plein écran</span>
                  </button>
                )}
              </div>

              {hasPdfAvailable && hasSummary && (
                <div className="flex shrink-0 items-center gap-1 border-b border-[var(--outline-soft)] bg-[var(--surface)] px-3 py-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectReaderTab('pdf')}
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
                    onClick={() => handleSelectReaderTab('summary')}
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
                      <TriSpinLoader
                        size={28}
                        label="Ouverture du PDF intégré"
                        className="text-[var(--primary)]"
                      />
                      <p className="text-sm font-semibold text-[var(--ink)]">
                        Ouverture du PDF…
                      </p>
                      <p className="text-xs text-[var(--subtle)]">
                        Enregistrement sur votre appareil pour la lecture hors ligne.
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
                      initialPage={lessonPages[activeLesson.id]?.page}
                      initialZoom={readerPrefs?.zoom}
                      initialFitMode={readerPrefs?.fitMode}
                      initialNightPdf={readerPrefs?.nightPdf}
                      onReaderPrefsChange={onReaderPrefsChange}
                      onPageChange={(page, numPages) =>
                        onLessonPageChange?.(activeLesson.id, page, numPages, 'pdf')
                      }
                      isPageBookmarked={(page) =>
                        Boolean(isPageBookmarked?.(activeLesson.id, page))
                      }
                      onTogglePageBookmark={(page) => onTogglePageBookmark?.(activeLesson, page)}
                    />
                  ) : safeDriveUrl ? (
                    <PdfReader
                      url={safeDriveUrl}
                      title={activeLesson.title}
                      fileName={activeLesson.fileName}
                      fullscreen={focusFullscreen}
                      onFullscreenChange={setFocusFullscreen}
                      footerSlot={lessonEndFooter}
                      initialPage={lessonPages[activeLesson.id]?.page}
                      initialZoom={readerPrefs?.zoom}
                      initialFitMode={readerPrefs?.fitMode}
                      initialNightPdf={readerPrefs?.nightPdf}
                      onReaderPrefsChange={onReaderPrefsChange}
                      onPageChange={(page, numPages) =>
                        onLessonPageChange?.(activeLesson.id, page, numPages, 'pdf')
                      }
                      isPageBookmarked={(page) =>
                        Boolean(isPageBookmarked?.(activeLesson.id, page))
                      }
                      onTogglePageBookmark={(page) => onTogglePageBookmark?.(activeLesson, page)}
                    />
                  ) : (
                    <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--surface-variant)] text-[var(--muted)]">
                        <FileText className="h-5 w-5" strokeWidth={1.8} />
                      </div>
                      <p className="mt-3 text-sm font-semibold text-[var(--ink)]">
                        {pdfError || 'PDF indisponible pour ce cours.'}
                      </p>
                      {isAdmin && pdfDebug && (
                        <p className="mt-3 max-w-md break-words rounded-[12px] bg-[var(--surface-variant)] px-3 py-2 font-mono-num text-[11px] text-[var(--muted)]">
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
                    {/* Compact Summary Tools Bar: Mini TOC + In-Summary Highlighted Search */}
                    <div className="shrink-0 space-y-2 border-b border-[var(--outline-soft)] bg-[var(--surface)]/80 px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            {summaryHeadings.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setSummaryTocOpen((v) => !v)}
                                aria-expanded={summaryTocOpen}
                                className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-xs font-semibold transition ${
                                  summaryTocOpen
                                    ? 'border-[var(--cours)] bg-[var(--cours-soft)] text-[var(--cours)]'
                                    : 'border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)]'
                                }`}
                              >
                                <List className="h-3.5 w-3.5" strokeWidth={1.8} />
                                <span>Sommaire ({summaryHeadings.length})</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSummarySearchOpen((v) => !v);
                                if (summarySearchOpen) setSummarySearch('');
                              }}
                              aria-expanded={summarySearchOpen}
                              className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-xs font-semibold transition ${
                                summarySearchOpen || summarySearch
                                  ? 'border-[var(--cours)] bg-[var(--cours-soft)] text-[var(--cours)]'
                                  : 'border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)]'
                              }`}
                            >
                              <Search className="h-3.5 w-3.5" strokeWidth={1.8} />
                              <span>Chercher dans le cours</span>
                            </button>
                          </div>
                        </div>

                        {summaryTocOpen && summaryHeadings.length > 0 && (
                          <div className="max-h-40 overflow-y-auto rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] p-2">
                            <div className="flex flex-wrap gap-1.5">
                              {summaryHeadings.map((h) => (
                                <button
                                  key={h.id}
                                  type="button"
                                  onClick={() => scrollToHeading(h.id)}
                                  className="rounded-lg border border-[var(--outline)] bg-[var(--surface)] px-2.5 py-1 text-start text-[11.5px] font-medium text-[var(--ink)] transition hover:border-[var(--cours)] hover:text-[var(--cours)]"
                                >
                                  {h.text}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {summarySearchOpen && (
                          <div className="flex items-center gap-1.5">
                            <div className="relative min-w-0 flex-1">
                              <input
                                type="search"
                                value={summarySearch}
                                onChange={(e) => {
                                  setSummarySearch(e.target.value);
                                  setSummaryHitIndex(0);
                                }}
                                placeholder="Mot-clé dans le résumé…"
                                className="h-9 w-full rounded-[10px] border border-[var(--outline)] bg-[var(--bg)] pe-8 ps-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--cours)]"
                              />
                              {summarySearch && (
                                <button
                                  type="button"
                                  onClick={() => setSummarySearch('')}
                                  aria-label="Effacer"
                                  className="absolute top-1/2 end-1.5 -translate-y-1/2 rounded p-1 text-[var(--subtle)] hover:text-[var(--ink)]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                            {summarySearch.trim().length >= 2 && (
                              <div className="flex shrink-0 items-center gap-1">
                                <span className="font-mono-num text-[11px] font-semibold text-[var(--muted)] tabular-nums">
                                  {summaryHitCount > 0 ? `${summaryHitIndex + 1}/${summaryHitCount}` : '0'}
                                </span>
                                <button
                                  type="button"
                                  disabled={summaryHitCount === 0}
                                  onClick={() => jumpSummaryHit(-1)}
                                  aria-label="Occurrence précédente"
                                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] disabled:opacity-40"
                                >
                                  <ChevronUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={summaryHitCount === 0}
                                  onClick={() => jumpSummaryHit(1)}
                                  aria-label="Occurrence suivante"
                                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] disabled:opacity-40"
                                >
                                  <ChevronDown className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                    </div>

                    <div
                      ref={summaryScrollRef}
                      className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
                      style={{ WebkitOverflowScrolling: 'touch' }}
                    >
                      <div className="mx-auto max-w-[760px] space-y-6 pb-8">
                        <SafeMarkdown
                          text={activeLesson.summaryText}
                          highlightQuery={summarySearch}
                        />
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
                            style={{
                              top: 'max(12px, env(safe-area-inset-top))',
                              boxShadow: 'var(--shadow-float)',
                            }}
                            className="fixed end-3 z-30 inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--outline)] bg-[var(--surface-warm)]/95 px-3.5 text-xs font-semibold text-[var(--ink)] backdrop-blur-md transition active:scale-95"
                          >
                            <X className="h-4 w-4" strokeWidth={1.8} />
                            <span>Fermer</span>
                          </button>
                          <div
                            className="h-full w-full overflow-y-auto overscroll-contain px-4 pt-12 pb-10 sm:px-8"
                            style={{ WebkitOverflowScrolling: 'touch' }}
                          >
                            <div className="mx-auto max-w-[760px] space-y-6">
                              <SafeMarkdown
                                text={activeLesson.summaryText}
                                highlightQuery={summarySearch}
                              />
                              {lessonEndFooter}
                            </div>
                          </div>
                        </div>,
                        document.body
                      )}
                  </>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--surface-variant)] text-[var(--muted)]">
                      <FileText className="h-5 w-5" strokeWidth={1.8} />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-[var(--ink)]">
                      Contenu indisponible pour ce cours
                    </p>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      Vous pouvez tout de même vous entraîner avec les exercices.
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
