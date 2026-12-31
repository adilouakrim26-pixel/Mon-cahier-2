import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  FileText,
  Search,
} from 'lucide-react';
import type { CourseModule, Lesson } from '../types';
import { lessonMatchesModule } from '../lib/firestoreData';
import { loadLessonPdfFromChunks } from '../lib/pdfChunks';
import { sanitizeExternalUrl } from '../lib/sanitize';
import { SafeMarkdown } from './SafeMarkdown';
import { PdfReader } from './PdfReader';

interface PolycopsViewProps {
  modules: CourseModule[];
  lessons: Lesson[];
  completedLessonIds: Set<string>;
  selectedModuleId: string;
  isAdmin?: boolean;
  initialLessonId?: string | null;
  openReaderOnMount?: boolean;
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
  onConsumeInitialLesson,
  onLessonOpen,
  onChangeModuleId,
  onToggleComplete,
  onPracticeLesson,
}) => {
  const [search, setSearch] = useState('');
  const [activeLessonId, setActiveLessonId] = useState<string | null>(initialLessonId || null);
  const [mobileShowReader, setMobileShowReader] = useState(Boolean(openReaderOnMount && initialLessonId));
  const [readerTab, setReaderTab] = useState<'summary' | 'pdf'>('pdf');
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Chunked Firestore PDF state (cached in IndexedDB for instant offline reads)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfDebug, setPdfDebug] = useState<string | undefined>(undefined);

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
    onLessonOpen?.(lessonId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

  return (
    <div className="space-y-4 mc-animate-in">
      {/* Header & Module Filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-editorial text-[26px] sm:text-3xl font-bold tracking-tight text-[var(--ink)]">
            Polycops & Résumés
          </h1>
          <p className="mt-0.5 text-sm text-[var(--muted)]">
            Ouvrez un cours, lisez le PDF ici, puis passez directement aux exercices.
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

      {/* Split View: Framed lesson cards on left + embedded PDF/Summary reader on right */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[350px_minmax(0,1fr)] items-start">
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

          <div className="max-h-[68dvh] space-y-2.5 overflow-y-auto pr-0.5 lg:max-h-[calc(100dvh-220px)]">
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
                    className={`flex min-h-[70px] w-full items-start gap-2.5 rounded-2xl border p-3 transition-colors ${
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
                        <span className="truncate max-w-[165px]">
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

        {/* Right Reading Pane (Embedded Chunked/URL HiDPI PDF Reader + Summary) */}
        <section
          className={`mc-card min-h-[420px] rounded-[26px] p-4 sm:p-6 ${
            mobileShowReader ? 'block' : 'hidden lg:block'
          }`}
        >
          {!activeLesson ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center text-center">
              <FileText className="h-10 w-10 text-[var(--outline)]" />
              <p className="mt-3 font-display text-base font-semibold text-[var(--ink)]">
                Sélectionnez un cours
              </p>
              <p className="mt-1 text-sm text-[var(--subtle)]">
                Choisissez une leçon dans la liste pour la lire immédiatement.
              </p>
            </div>
          ) : (
            <div className="mx-auto max-w-[820px]">
              {/* Mobile back button */}
              <button
                type="button"
                onClick={() => setMobileShowReader(false)}
                className="mb-3 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[var(--surface-variant)]/65 px-3 text-sm font-semibold text-[var(--primary)] transition active:scale-[0.98] lg:hidden"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Liste des cours</span>
              </button>

              {/* Lesson Title & Meta */}
              <div className="text-xs font-medium text-[var(--subtle)]">
                <span>{activeLesson.moduleTitle || 'Module IPS1'}</span>
                <span aria-hidden="true"> · </span>
                <span className="uppercase">{activeLesson.contentType}</span>
                {activeLesson.pageCount ? (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="tabular-nums">{activeLesson.pageCount} pages</span>
                  </>
                ) : null}
              </div>

              <h2 className="mt-1 font-display text-xl sm:text-[26px] font-bold leading-tight tracking-tight text-[var(--ink)]">
                {activeLesson.title}
              </h2>

              {/* Primary Quick Actions */}
              <div className="mt-4 flex flex-wrap items-center gap-2 border-b border-[var(--outline-soft)] pb-4">
                <button
                  type="button"
                  onClick={() => void handleToggle(activeLesson.id, activeIsDone)}
                  disabled={togglingId === activeLesson.id}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition whitespace-nowrap ${
                    activeIsDone
                      ? 'border border-[var(--success)]/45 bg-[var(--success-soft)] text-[var(--success)]'
                      : 'border border-[var(--outline)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--primary)]'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{activeIsDone ? 'Lue' : 'Marquer lue'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onPracticeLesson(activeLesson)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)] transition active:scale-[0.98] hover:opacity-93 whitespace-nowrap"
                >
                  <ClipboardCheck className="h-4 w-4 shrink-0" />
                  <span>S’entraîner</span>
                </button>
              </div>

              {/* Switcher only when BOTH PDF and text summary exist */}
              {hasPdfAvailable && hasSummary && (
                <div className="mt-4 inline-flex rounded-xl border border-[var(--outline-soft)] bg-[var(--surface-variant)]/75 p-1">
                  <button
                    type="button"
                    onClick={() => setReaderTab('pdf')}
                    className={`min-h-[38px] rounded-lg px-4 text-xs font-bold transition ${
                      readerTab === 'pdf'
                        ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                        : 'text-[var(--subtle)] hover:text-[var(--ink)]'
                    }`}
                  >
                    PDF intégré
                  </button>
                  <button
                    type="button"
                    onClick={() => setReaderTab('summary')}
                    className={`min-h-[38px] rounded-lg px-4 text-xs font-bold transition ${
                      readerTab === 'summary'
                        ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                        : 'text-[var(--subtle)] hover:text-[var(--ink)]'
                    }`}
                  >
                    Résumé
                  </button>
                </div>
              )}

              {/* Reading Content */}
              <div className="pt-4">
                {readerTab === 'pdf' && hasPdfAvailable ? (
                  safeDriveUrl ? (
                    <PdfReader
                      url={safeDriveUrl}
                      title={activeLesson.title}
                      fileName={activeLesson.fileName}
                    />
                  ) : pdfLoading ? (
                    <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)] p-6 text-center">
                      <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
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
                    />
                  ) : (
                    <div className="rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)] p-5 text-center">
                      <FileText className="mx-auto h-8 w-8 text-[var(--outline)]" />
                      <p className="mt-2.5 text-sm font-semibold text-[var(--ink)]">
                        {pdfError || 'PDF indisponible pour ce cours.'}
                      </p>
                      {isAdmin && pdfDebug && (
                        <p className="mt-3 rounded-xl bg-[var(--surface-variant)]/70 px-3 py-2 font-mono-num text-[11px] text-[var(--muted)] break-words">
                          Info Admin : {pdfDebug}
                        </p>
                      )}
                    </div>
                  )
                ) : hasSummary ? (
                  <SafeMarkdown text={activeLesson.summaryText} />
                ) : (
                  <div className="rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)] p-5 text-center">
                    <FileText className="mx-auto h-8 w-8 text-[var(--outline)]" />
                    <p className="mt-2.5 text-sm font-semibold text-[var(--ink)]">
                      Contenu indisponible pour ce cours
                    </p>
                    <p className="mt-1 text-xs text-[var(--subtle)]">
                      Vous pouvez tout de même vous entraîner avec les exercices QCM.
                    </p>
                  </div>
                )}
              </div>

              {/* Bottom Flow Footer: Practice QCM or Jump to Next Lesson */}
              <div className="mt-6 flex flex-col gap-2.5 border-t border-[var(--outline-soft)] pt-5 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={() => onPracticeLesson(activeLesson)}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-5 text-sm font-bold text-[var(--on-primary)] transition active:scale-[0.98]"
                >
                  <ClipboardCheck className="h-4 w-4 shrink-0" />
                  <span>Faire des exercices sur ce cours</span>
                </button>

                {nextLesson && (
                  <button
                    type="button"
                    onClick={() => handleSelectLesson(nextLesson.id)}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border border-[var(--outline)] bg-[var(--bg)] px-4 text-sm font-semibold text-[var(--ink)] transition hover:border-[var(--primary)]"
                  >
                    <span className="truncate max-w-[190px]">Suivant : {nextLesson.title}</span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
