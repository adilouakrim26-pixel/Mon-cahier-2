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
import { useLanguage } from '../hooks/useLanguage';
import {
  buildSmartLessonDisplayMap,
  formatLessonDisplayTitle,
  getLessonTopicVisual,
  sortLessonsIntelligently,
} from '../lib/moduleMeta';
import { getModuleTone, ModuleArtwork } from './ModuleArtwork';
import { ActionPopoverMenu, type PopoverMenuItem } from './ActionPopoverMenu';
import { ConfirmDialog } from './ConfirmDialog';
import { MoveModuleDialog, RenameDialog } from './AdminQuickModals';
import { extractMarkdownHeadings, SafeMarkdown } from './SafeMarkdown';
import { PdfReader } from './PdfReader';
import { TriSpinLoader, VerifyCheckIcon } from './MicroMotions';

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
  onOpenQuickQuiz?: (lesson: Lesson) => void;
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
  onOpenQuickQuiz,
  onBackToQuiz,
  backToQuizLabel,
  onRefreshData,
  onNotify,
}) => {
  const { t } = useLanguage();
  const [search, setSearch] = useState('');
  const [activeLessonId, setActiveLessonId] = useState<string | null>(initialLessonId || null);
  const [mobileShowReader, setMobileShowReader] = useState(
    Boolean(openReaderOnMount && initialLessonId)
  );
  const [readerTab, setReaderTab] = useState<'summary' | 'pdf'>('pdf');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [justToggledId, setJustToggledId] = useState<string | null>(null);
  const [focusFullscreen, setFocusFullscreen] = useState(false);
  const [summaryExitNudge, setSummaryExitNudge] = useState(false);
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

  // Phone hardware Back button exits mobile lesson reader back to the lesson list (when NOT in fullscreen)
  useBackHandler(mobileShowReader && !focusFullscreen, 'lesson_reader', () => {
    setMobileShowReader(false);
  });

  // Lock back navigation during Summary fullscreen mode; nudge the Liquid Glass X button instead
  useEffect(() => {
    if (!focusFullscreen || readerTab !== 'summary' || typeof window === 'undefined') return;
    const guardState = { __mcSummaryFullscreenLock: true };
    try {
      window.history.pushState(guardState, '');
    } catch {
      // ignore
    }
    const onPopState = () => {
      try {
        window.history.pushState(guardState, '');
      } catch {
        // ignore
      }
      setSummaryExitNudge(false);
      window.requestAnimationFrame(() => setSummaryExitNudge(true));
      window.setTimeout(() => setSummaryExitNudge(false), 620);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [focusFullscreen, readerTab]);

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
      if (hasCustomLessonOrderForModule(selectedModuleId)) {
        list = applyLessonOrder(selectedModuleId, list);
      } else {
        list = sortLessonsIntelligently(list, selectedModule);
      }
    }

    return list;
  }, [
    lessons,
    selectedModuleId,
    selectedModule,
    isInsideSingleModule,
    search,
    applyLessonOrder,
    hasCustomLessonOrderForModule,
  ]);

  const smartDisplayMap = useMemo(
    () => buildSmartLessonDisplayMap(filteredLessons, isInsideSingleModule ? selectedModule : null),
    [filteredLessons, isInsideSingleModule, selectedModule]
  );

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
    onNotify?.('Téléchargement hors ligne en cours…');
    const res = await cacheLessonForOffline(lesson);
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

  const triggerExercisesForLesson = (lesson: Lesson) => {
    if (onOpenQuickQuiz) {
      onOpenQuickQuiz(lesson);
    } else if (onQuickPracticeLesson && activeQuestionCount > 0) {
      onQuickPracticeLesson(lesson);
    } else {
      onPracticeLesson(lesson);
    }
  };

  const lessonEndFooter = activeLesson ? (
    <div className="mc-card flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => triggerExercisesForLesson(activeLesson)}
          className="mc-btn-primary flex-1 sm:flex-none active:scale-[0.96]"
        >
          <ClipboardCheck className="h-4 w-4 shrink-0" strokeWidth={1.9} />
          <span>{t.endLessonExercises}</span>
        </button>
        {onQuickPracticeLesson && activeQuestionCount > 0 && !onOpenQuickQuiz && (
          <button
            type="button"
            onClick={() => onPracticeLesson(activeLesson)}
            aria-label="Configurer la série d’exercices"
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
          className="mc-btn-secondary active:scale-[0.96]"
        >
          <span className="max-w-[190px] truncate">
            {t.nextLesson} · {nextLesson.title}
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-[var(--cours)] rtl:rotate-180" strokeWidth={1.8} />
        </button>
      )}
    </div>
  ) : null;

  return (
    <div className={mobileShowReader ? 'space-y-4' : 'space-y-4 mc-view-enter'}>
      {/* Compact Module Header: Full module title + module emblem + Back button on the right */}
      {!mobileShowReader && (() => {
        const headerTone = selectedModule
          ? getModuleTone(selectedModule.artworkKey, selectedModule.code, selectedModule.title)
          : null;
        return (
          <div
            dir="ltr"
            className="flex items-center justify-between gap-3 pt-0.5 pb-1"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {selectedModule && (
                <ModuleArtwork
                  artworkKey={selectedModule.artworkKey}
                  code={selectedModule.code}
                  title={selectedModule.title}
                  size="sm"
                />
              )}
              <div className="min-w-0 flex-1">
                <h1
                  style={headerTone ? { color: headerTone.accent } : undefined}
                  className="line-clamp-2 text-[19px] font-extrabold leading-tight tracking-tight text-[var(--ink)] sm:text-[23px]"
                >
                  {selectedModule ? selectedModule.title : t.navCours}
                </h1>
                <p className="mt-0.5 text-[12px] font-semibold text-[var(--ink)]/70 tabular-nums">
                  {t.coursesCount(filteredLessons.length)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onBackToModules}
              aria-label={t.backToModules}
              style={
                headerTone
                  ? {
                      borderColor: headerTone.border,
                      color: headerTone.accent,
                      background: headerTone.cardBg,
                    }
                  : undefined
              }
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[var(--outline)] bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--primary)] shadow-[0_4px_12px_-6px_rgba(11,31,20,0.16)] transition active:scale-92"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={2.3} />
              <span className="hidden sm:inline">{t.backToModules}</span>
            </button>
          </div>
        );
      })()}

      {/* Split View on Desktop; Full-Viewport Immersive Reader on Mobile */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Left Framed Lesson Cards (no search bar here so lessons appear immediately on open) */}
        <section className={`space-y-2 ${mobileShowReader ? 'hidden lg:block' : 'block'}`}>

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
            className="space-y-2.5 pb-10 lg:max-h-[calc(100dvh-195px)] lg:overflow-y-auto lg:pr-0.5 lg:pb-6"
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
                const offlineReady = isLessonOfflineReady(lesson, cachedOfflineIds);
                const dragProps = getItemProps(lesson.id, idx);
                const parentMod =
                  selectedModule || modules.find((m) => m.id === lesson.moduleId) || null;
                const modTone = getModuleTone(
                  parentMod?.artworkKey,
                  parentMod?.code,
                  parentMod?.title
                );
                const topic = getLessonTopicVisual(lesson, idx);
                const TopicIcon = topic.icon;
                const lastAtt = lastAttemptByLesson.get(lesson.id);
                const totalQ = lessonQuestionCounts.get(lesson.id) || 0;
                const smart = smartDisplayMap.get(lesson.id);
                const cleanTitle = smart?.displayTitle || formatLessonDisplayTitle(lesson.title, parentMod);

                return (
                  <div
                    key={lesson.id}
                    ref={dragProps.ref}
                    onPointerDown={dragProps.onPointerDown}
                    onContextMenu={dragProps.onContextMenu}
                    style={{
                      ...dragProps.style,
                      background: dragProps.isDraggedItem ? modTone.soft : modTone.cardBg,
                      borderColor: selected ? modTone.accent : modTone.border,
                      boxShadow: selected
                        ? modTone.shadowStrong
                        : modTone.shadow,
                    }}
                    className={
                      dragProps.isDraggedItem
                        ? 'flex min-h-[70px] w-full items-center justify-center rounded-[20px] border-2 border-dashed'
                        : `group relative flex min-h-[70px] w-full items-center gap-2.5 overflow-hidden rounded-[20px] px-3 py-2.5 select-none transition-all duration-180 active:scale-[0.985] ${
                            selected ? 'border-2' : 'border'
                          }`
                    }
                  >
                    {!dragProps.isDraggedItem && (
                      <>
                        {/* Subtle decorative halo behind the icon badge to reinforce module identity */}
                        <div
                          aria-hidden="true"
                          style={{
                            background: `radial-gradient(circle at 12% 50%, ${modTone.soft} 0%, transparent 55%)`,
                          }}
                          className="pointer-events-none absolute inset-0"
                        />

                        {/* Large Crisp Editorial Index Numeral + Crafted Topic Icon in Module Color */}
                        <button
                          type="button"
                          onClick={() => {
                            if (shouldSuppressClick()) return;
                            handleSelectLesson(lesson.id);
                          }}
                          className="relative flex min-w-0 flex-1 items-center gap-2.5 text-start"
                        >
                          <span
                            style={{ color: modTone.accent }}
                            className="w-[30px] shrink-0 font-condensed text-[27px] font-extrabold leading-none opacity-55 tabular-nums transition-opacity group-hover:opacity-80 dark:opacity-70"
                            aria-hidden="true"
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>

                          {/* Distinct Topic-Specific Icon crafted inside parent module's identity badge */}
                          <span
                            style={{
                              background: modTone.badgeBg,
                              color: modTone.accent,
                              borderColor: modTone.border,
                              boxShadow: modTone.shadow,
                            }}
                            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] border"
                            aria-hidden="true"
                          >
                            <span
                              style={{ borderColor: modTone.subtleBorder }}
                              className="pointer-events-none absolute inset-[2px] rounded-[10px] border border-dashed"
                            />
                            <TopicIcon className="relative h-[19px] w-[19px]" strokeWidth={2.2} />
                          </span>

                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14.5px] font-bold leading-snug text-[var(--ink)]">
                              {smart?.marker ? (
                                <>
                                  <span style={{ color: modTone.accent }} className="font-extrabold">
                                    {smart.marker}
                                  </span>
                                  {smart.topicPart ? (
                                    <span className="font-semibold text-[var(--ink)]">
                                      {' · '}
                                      {smart.topicPart}
                                    </span>
                                  ) : null}
                                </>
                              ) : (
                                cleanTitle
                              )}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11.5px] font-semibold text-[var(--ink)]/75 tabular-nums">
                              {lastAtt && (
                                <span
                                  style={{ color: modTone.accent }}
                                  className="font-bold"
                                >
                                  {formatMoroccanGrade(lastAtt.score, lastAtt.total)}
                                </span>
                              )}
                              {lastAtt && (totalQ > 0 || lesson.pageCount) && (
                                <span aria-hidden="true">·</span>
                              )}
                              {totalQ > 0 && <span className="font-mono-num">{totalQ} Q</span>}
                              {lesson.pageCount ? (
                                <>
                                  {totalQ > 0 && <span aria-hidden="true">·</span>}
                                  <span>{lesson.pageCount} p.</span>
                                </>
                              ) : null}
                              {offlineReady && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-bold text-[var(--success)]">OK</span>
                                </>
                              )}
                            </div>
                          </div>
                        </button>

                        {/* Compact Complete Check + Three Dots */}
                        <div className="relative flex shrink-0 items-center gap-0.5" data-no-drag="true">
                          <button
                            type="button"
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
                            className="flex h-9 w-9 items-center justify-center rounded-full transition active:scale-90"
                          >
                            <VerifyCheckIcon
                              size={19}
                              done={done}
                              animate={justToggledId === lesson.id}
                            />
                          </button>

                          <ActionPopoverMenu
                            menuId={`lesson_${lesson.id}`}
                            ariaLabel={`Actions pour ${lesson.title}`}
                            items={buildLessonMenuItems(lesson, idx)}
                            buttonClassName="h-9 w-9 rounded-full"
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

              {/* Clean Focused Reader Top Bar — ONLY Exercices + Fullscreen (+ mobile close) */}
              <div
                style={{
                  paddingTop:
                    mobileShowReader && !onBackToQuiz
                      ? 'max(8px, env(safe-area-inset-top))'
                      : undefined,
                }}
                className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--outline)] bg-[var(--surface)] px-3 py-2.5 sm:px-4"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileShowReader(false)}
                    aria-label={t.close}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--outline)] bg-[var(--surface-warm)] text-[var(--ink)] transition active:scale-90 lg:hidden"
                  >
                    <ArrowLeft className="h-4 w-4 rtl:rotate-180" strokeWidth={2} />
                  </button>

                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-[14.5px] font-bold leading-tight text-[var(--ink)] sm:text-[15.5px]">
                      {activeLesson.title}
                    </h2>
                    <p className="truncate text-[11px] font-medium text-[var(--muted)] tabular-nums">
                      {activeLesson.moduleTitle || 'IPS1'}
                      {activeLesson.pageCount ? ` · ${activeLesson.pageCount} p.` : ''}
                      {activeOfflineReady ? ' · Hors ligne' : ''}
                    </p>
                  </div>
                </div>

                {/* Strictly ONLY: Exercices + Fullscreen */}
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => triggerExercisesForLesson(activeLesson)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-br from-[#0B4D25] to-[#15803D] px-3.5 text-xs font-bold text-white shadow-sm transition hover:opacity-95 active:scale-95 whitespace-nowrap"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                    <span>{t.exercises}</span>
                  </button>

                  {(hasPdfAvailable || hasSummary) && (
                    <button
                      type="button"
                      onClick={() => setFocusFullscreen(true)}
                      aria-label={t.fullscreen}
                      title={t.fullscreen}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--outline)] bg-[var(--surface-warm)] text-[var(--ink)] transition hover:bg-[var(--surface-variant)] active:scale-90 sm:w-auto sm:gap-1.5 sm:px-3"
                    >
                      <Maximize2 className="h-4 w-4 shrink-0" strokeWidth={2} />
                      <span className="hidden text-xs font-semibold sm:inline">{t.fullscreen}</span>
                    </button>
                  )}
                </div>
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
                            aria-label={t.exitFullscreenHint}
                            style={{
                              top: 'max(14px, env(safe-area-inset-top))',
                            }}
                            className={`liquid-glass-exit fixed end-3.5 z-30 flex h-11 w-11 items-center justify-center rounded-full ${
                              summaryExitNudge ? 'mc-exit-nudge' : ''
                            }`}
                          >
                            <X className="h-5 w-5" strokeWidth={2.2} />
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
