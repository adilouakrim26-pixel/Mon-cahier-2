import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Search,
} from 'lucide-react';
import type { CourseModule, Lesson } from '../types';
import { sanitizeExternalUrl } from '../lib/sanitize';
import { SafeMarkdown } from './SafeMarkdown';

interface PolycopsViewProps {
  modules: CourseModule[];
  lessons: Lesson[];
  completedLessonIds: Set<string>;
  selectedModuleId: string;
  onChangeModuleId: (moduleId: string) => void;
  onToggleComplete: (lessonId: string, markDone: boolean) => Promise<void>;
  onPracticeLesson: (lesson: Lesson) => void;
}

export const PolycopsView: React.FC<PolycopsViewProps> = ({
  modules,
  lessons,
  completedLessonIds,
  selectedModuleId,
  onChangeModuleId,
  onToggleComplete,
  onPracticeLesson,
}) => {
  const [search, setSearch] = useState('');
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [mobileShowReader, setMobileShowReader] = useState(false);
  const [toggling, setToggling] = useState(false);

  const filteredLessons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lessons.filter((lesson) => {
      if (selectedModuleId && selectedModuleId !== 'all' && lesson.moduleId !== selectedModuleId) {
        return false;
      }
      if (!q) return true;
      const haystack = [lesson.title, lesson.moduleTitle, lesson.fileName, ...lesson.keywords]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [lessons, selectedModuleId, search]);

  useEffect(() => {
    if (filteredLessons.length === 0) {
      setActiveLessonId(null);
      return;
    }
    if (!activeLessonId || !filteredLessons.some((l) => l.id === activeLessonId)) {
      setActiveLessonId(filteredLessons[0].id);
    }
  }, [filteredLessons, activeLessonId]);

  const activeLesson = useMemo(
    () => filteredLessons.find((l) => l.id === activeLessonId) || null,
    [filteredLessons, activeLessonId]
  );

  const activeIsDone = activeLesson ? completedLessonIds.has(activeLesson.id) : false;
  const safeDriveUrl = activeLesson ? sanitizeExternalUrl(activeLesson.driveUrl) : null;

  const handleSelectLesson = (lessonId: string) => {
    setActiveLessonId(lessonId);
    setMobileShowReader(true);
  };

  const handleToggle = async () => {
    if (!activeLesson || toggling) return;
    setToggling(true);
    try {
      await onToggleComplete(activeLesson.id, !activeIsDone);
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="space-y-5 mc-animate-in">
      {/* Header & Module Filter */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)]">
            Polycops & Résumés
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Lisez vos cours hors ligne, marquez votre avancement et lancez un QCM ciblé.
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
            className="min-h-[48px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink)] outline-none transition focus:border-[var(--primary)]"
          >
            <option value="all">Tous les modules ({lessons.length})</option>
            {modules.map((m) => {
              const count = lessons.filter((l) => l.moduleId === m.id).length;
              return (
                <option key={m.id} value={m.id}>
                  {m.code} — {m.shortTitle || m.title} ({count})
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {/* Split View: 360px lesson list on PC left + max-width 780px reader on right */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_minmax(0,1fr)] items-start">
        {/* Left Lesson List */}
        <section
          className={`mc-card overflow-hidden rounded-[26px] ${
            mobileShowReader ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="border-b border-[var(--outline-soft)] p-3.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrer les leçons…"
                aria-label="Filtrer les leçons"
                className="min-h-[44px] w-full rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/60 pr-3 pl-10 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none focus:border-[var(--primary)]"
              />
            </div>
          </div>

          <div className="max-h-[65dvh] overflow-y-auto divide-y divide-[var(--outline-soft)] lg:max-h-[calc(100dvh-230px)]">
            {filteredLessons.length === 0 ? (
              <div className="p-8 text-center text-sm text-[var(--subtle)]">
                Aucune leçon ne correspond à ce filtre.
              </div>
            ) : (
              filteredLessons.map((lesson) => {
                const selected = lesson.id === activeLessonId;
                const done = completedLessonIds.has(lesson.id);
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => handleSelectLesson(lesson.id)}
                    className={`flex min-h-[68px] w-full items-start gap-3 px-4 py-3.5 text-left transition ${
                      selected
                        ? 'bg-[var(--primary-soft)]'
                        : 'hover:bg-[var(--surface-variant)]/50'
                    }`}
                  >
                    <span className="mt-0.5 shrink-0" aria-hidden="true">
                      {done ? (
                        <CheckCircle2 className="h-5 w-5 text-[var(--success)]" />
                      ) : (
                        <Circle className="h-5 w-5 text-[var(--outline)]" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-semibold leading-snug text-[var(--ink)]">
                        {lesson.title}
                      </p>
                      <p className="mt-1 text-xs text-[var(--subtle)]">
                        {lesson.moduleTitle || 'Module'}
                        {lesson.pageCount ? ` · ${lesson.pageCount} p.` : ''}
                        {done ? ' · Lue' : ''}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Reading Pane */}
        <section
          className={`mc-card min-h-[420px] rounded-[26px] p-5 sm:p-8 ${
            mobileShowReader ? 'block' : 'hidden lg:block'
          }`}
        >
          {!activeLesson ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center text-center">
              <FileText className="h-10 w-10 text-[var(--outline)]" />
              <p className="mt-3 font-display text-base font-semibold text-[var(--ink)]">
                Sélectionnez un polycop
              </p>
              <p className="mt-1 text-sm text-[var(--subtle)]">
                Choisissez une leçon dans la liste pour afficher son résumé.
              </p>
            </div>
          ) : (
            <div className="mx-auto max-w-[780px]">
              {/* Mobile back button */}
              <button
                type="button"
                onClick={() => setMobileShowReader(false)}
                className="mb-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl px-2 text-sm font-semibold text-[var(--primary)] hover:bg-[var(--primary-soft)] lg:hidden"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Toutes les leçons</span>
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

              <h2 className="mt-2 font-display text-2xl sm:text-[28px] font-bold leading-tight tracking-tight text-[var(--ink)]">
                {activeLesson.title}
              </h2>

              {/* Action Buttons */}
              <div className="mt-5 flex flex-wrap gap-2.5 border-b border-[var(--outline-soft)] pb-5">
                <button
                  type="button"
                  onClick={handleToggle}
                  disabled={toggling}
                  className={`inline-flex min-h-[48px] items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold transition whitespace-nowrap ${
                    activeIsDone
                      ? 'border border-[var(--success)]/45 bg-[var(--success-soft)] text-[var(--success)]'
                      : 'border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--primary)]'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{activeIsDone ? 'Marquée comme lue' : 'Marquer comme lue'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onPracticeLesson(activeLesson)}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-[var(--primary)] px-4 py-2.5 text-sm font-semibold text-[var(--on-primary)] transition hover:opacity-92 whitespace-nowrap"
                >
                  <ClipboardCheck className="h-4 w-4 shrink-0" />
                  <span>S’entraîner sur ce cours</span>
                </button>

                {safeDriveUrl && (
                  <a
                    href={safeDriveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl border border-[var(--gold)]/60 bg-[var(--gold-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--gold-ink)] transition hover:opacity-92 whitespace-nowrap"
                  >
                    <ExternalLink className="h-4 w-4 shrink-0" />
                    <span>Ouvrir le PDF / Drive</span>
                  </a>
                )}
              </div>

              {/* Readable Summary */}
              <div className="pt-6">
                <SafeMarkdown text={activeLesson.summaryText} />
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
