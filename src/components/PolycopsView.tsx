import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  FileText,
  Maximize2,
  Printer,
  Search,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson } from '../types';
import { lessonMatchesModule } from '../lib/firestoreData';
import { loadLessonPdfFromChunks } from '../lib/pdfChunks';
import { sanitizeExternalUrl } from '../lib/sanitize';
import { useBackHandler } from '../hooks/useBackHandler';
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
  onConsumeInitialLesson?: () => void;
  onLessonOpen?: (lessonId: string) => void;
  onChangeModuleId: (moduleId: string) => void;
  onToggleComplete: (lessonId: string, markDone: boolean) => Promise<void>;
  onPracticeLesson: (lesson: Lesson) => void;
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
  onConsumeInitialLesson,
  onLessonOpen,
  onChangeModuleId,
  onToggleComplete,
  onPracticeLesson,
}) => {
  const [polycopMode, setPolycopMode] = useState<'builder' | 'reader'>(
    openReaderOnMount || initialLessonId || (selectedModuleId && selectedModuleId !== 'all')
      ? 'reader'
      : 'builder'
  );
  const [search, setSearch] = useState('');
  const [activeLessonId, setActiveLessonId] = useState<string | null>(initialLessonId || null);
  const [mobileShowReader, setMobileShowReader] = useState(
    Boolean(openReaderOnMount && initialLessonId)
  );
  const [readerTab, setReaderTab] = useState<'summary' | 'pdf'>('pdf');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [focusFullscreen, setFocusFullscreen] = useState(false);

  // Chunked Firestore PDF state (cached in IndexedDB for instant offline reads)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfDebug, setPdfDebug] = useState<string | undefined>(undefined);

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

  const filteredLessons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lessons.filter((lesson) => {
      if (selectedModuleId && selectedModuleId !== 'all') {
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
  }, [lessons, selectedModuleId, selectedModule, search]);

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
  const hasSummary = Boolean(activeLesson?.summaryText && activeLesson.summaryText.trim().length > 0);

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

  // Fetch & reassemble chunked PDF from Firestore when reading pane shows a chunked PDF
  useEffect(() => {
    setPdfBytes(null);
    setPdfError(null);
    setPdfDebug(undefined);

    if (!activeLesson || !hasChunkedPdf || safeDriveUrl) {
      setPdfLoading(false);
      return;
    }

    let cancelled = false;
    setPdfLoading(true);

    void loadLessonPdfFromChunks(activeLesson.id).then((res) => {
      if (cancelled) return;
      setPdfBytes(res.bytes);
      setPdfError(res.error);
      setPdfDebug(res.debugInfo);
      setPdfLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [activeLesson?.id, hasChunkedPdf, safeDriveUrl]);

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
          <ArrowRight className="h-4 w-4 shrink-0 text-[var(--primary)]" />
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
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
            {/* Left Framed Lesson Cards */}
            <section className={`space-y-3 ${mobileShowReader ? 'hidden lg:block' : 'block'}`}>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrer les cours…"
              aria-label="Filtrer les cours"
              className="min-h-[46px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--surface)] pr-3 pl-10 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none focus:border-[var(--primary)]"
            />
          </div>

          <div className="max-h-[68dvh] space-y-2.5 overflow-y-auto pr-0.5 lg:max-h-[calc(100dvh-215px)]">
            {filteredLessons.length === 0 ? (
              <div className="mc-card rounded-2xl p-6 text-center text-sm text-[var(--subtle)]">
                <p>
                  {lessons.length === 0
                    ? 'Aucune leçon chargée pour le moment.'
                    : 'Aucune leçon ne correspond à ce filtre.'}
                </p>
                {lessons.length > 0 && selectedModuleId !== 'all' && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeModuleId('all');
                      setSearch('');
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
                const lessonHasPdf = Boolean(
                  sanitizeExternalUrl(lesson.driveUrl) ||
                    (lesson.chunkCount && lesson.chunkCount > 0) ||
                    lesson.contentType === 'pdf'
                );
                return (
                  <div
                    key={lesson.id}
                    className={`flex min-h-[68px] w-full items-start gap-2.5 rounded-2xl border p-3 transition-colors ${
                      selected
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)] shadow-sm'
                        : 'border-[var(--outline)]/60 bg-[var(--surface)] shadow-[0_1px_6px_rgba(6,50,38,0.03)] hover:border-[var(--gold)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggle(lesson.id, done);
                      }}
                      disabled={togglingId === lesson.id}
                      aria-label={done ? 'Marquer comme non lue' : 'Marquer comme lue'}
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition active:scale-90"
                    >
                      {done ? (
                        <CheckCircle2 className="h-5 w-5 text-[var(--success)]" />
                      ) : (
                        <Circle className="h-5 w-5 text-[var(--outline)] hover:text-[var(--primary)]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectLesson(lesson.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="text-[14px] font-semibold leading-snug text-[var(--ink)]">
                        {lesson.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[var(--subtle)]">
                        <span className="font-mono-num font-semibold text-[var(--primary)]">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="max-w-[165px] truncate">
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
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/*
          Reading Pane:
          - On MOBILE when open: takes FULL VIEWPORT (fixed inset-0 z-50 h-dvh w-screen)
            so the lesson itself gets ~90% of the screen with internal scroll & zero distraction!
          - On DESKTOP: docked split-pane taking full viewport height right next to lesson list.
        */}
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
              {/* Ultra-Slim Single-Line Reader Top Bar (gives maximum room to the lesson!) */}
              <div
                style={{ paddingTop: mobileShowReader ? 'max(6px, env(safe-area-inset-top))' : undefined }}
                className="flex shrink-0 items-center gap-2 border-b border-[var(--outline-soft)] bg-[var(--surface)] px-2.5 py-2 sm:px-3.5"
              >
                {/* Explicit Back Button (returns to lessons list) */}
                <button
                  type="button"
                  onClick={() => setMobileShowReader(false)}
                  aria-label="Retour à la liste des cours"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-variant)]/80 text-[var(--primary)] transition active:scale-95 lg:hidden"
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

                {/* Quick Read Toggle Icon */}
                <button
                  type="button"
                  onClick={() => void handleToggle(activeLesson.id, activeIsDone)}
                  disabled={togglingId === activeLesson.id}
                  aria-label={activeIsDone ? 'Marquer comme non lue' : 'Marquer comme lue'}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition active:scale-95 ${
                    activeIsDone
                      ? 'border-[var(--success)]/45 bg-[var(--success-soft)] text-[var(--success)]'
                      : 'border-[var(--outline)]/70 bg-[var(--bg)] text-[var(--muted)]'
                  }`}
                >
                  <CheckCircle2 className="h-4.5 w-4.5" />
                </button>

                {/* Quick QCM Action */}
                <button
                  type="button"
                  onClick={() => onPracticeLesson(activeLesson)}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--primary)] px-2.5 text-xs font-bold text-[var(--on-primary)] transition active:scale-95 whitespace-nowrap sm:px-3"
                >
                  <ClipboardCheck className="h-4 w-4 shrink-0" />
                  <span>QCM</span>
                </button>

                {/* Single Focus Full-Screen Button */}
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

              {/* Optional compact switcher ONLY when BOTH PDF and text summary exist */}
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

              {/* Edge-to-Edge Scrollable Lesson Reading Area (takes ALL remaining space!) */}
              <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
                {readerTab === 'pdf' && hasPdfAvailable ? (
                  safeDriveUrl ? (
                    <PdfReader
                      url={safeDriveUrl}
                      title={activeLesson.title}
                      fileName={activeLesson.fileName}
                      fullscreen={focusFullscreen}
                      onFullscreenChange={setFocusFullscreen}
                      footerSlot={lessonEndFooter}
                    />
                  ) : pdfLoading ? (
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
                      {lessonEndFooter && <div className="mt-5 w-full max-w-md">{lessonEndFooter}</div>}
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
                            className="fixed right-3 z-30 inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--outline)]/60 bg-[var(--surface)]/92 px-3.5 text-xs font-bold text-[var(--ink)] shadow-xl backdrop-blur-md transition active:scale-95"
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
                    {lessonEndFooter && <div className="mt-5 w-full max-w-md">{lessonEndFooter}</div>}
                  </div>
                )}
              </div>
            </>
          )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
