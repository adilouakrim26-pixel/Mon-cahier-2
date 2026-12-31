import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  ClipboardCheck,
  Search,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson } from '../types';
import { ModuleArtwork } from './ModuleArtwork';

interface ModulesViewProps {
  modules: CourseModule[];
  lessons: Lesson[];
  completedLessonIds: Set<string>;
  lastLesson: Lesson | null;
  onOpenModule: (moduleId: string) => void;
  onOpenLesson: (lesson: Lesson) => void;
  onPracticeModule: (moduleId: string) => void;
  onPracticeLesson: (lesson: Lesson) => void;
}

export const ModulesView: React.FC<ModulesViewProps> = ({
  modules,
  lessons,
  completedLessonIds,
  lastLesson,
  onOpenModule,
  onOpenLesson,
  onPracticeModule,
  onPracticeLesson,
}) => {
  const [query, setQuery] = useState('');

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

  const totalCompleted = useMemo(
    () => lessons.filter((l) => completedLessonIds.has(l.id)).length,
    [lessons, completedLessonIds]
  );

  const overallPercent = lessons.length > 0 ? Math.round((totalCompleted / lessons.length) * 100) : 0;

  const trimmedQuery = query.trim().toLowerCase();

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

  return (
    <div className="space-y-5 mc-animate-in">
      {/* Compact Emerald Hero Banner */}
      <section className="hero-emerald rounded-[26px] p-5 sm:p-7 shadow-md">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold tracking-wide text-[#D4AF6A]">
              Programme IPS1 · UM6SS
            </p>
            <h1 className="mt-1 font-editorial text-[26px] sm:text-[32px] font-bold tracking-tight text-[#FFFEFA] text-balance">
              Vos cours & modules
            </h1>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[#E1EFE7]/90">
              Choisissez un module pour lire vos cours ou lancez directement les exercices.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 sm:gap-6 shrink-0 border-t border-white/15 pt-3.5 sm:border-t-0 sm:pt-0">
            <div>
              <p className="font-mono-num text-2xl sm:text-[28px] font-bold text-[#FFFEFA] tabular-nums">
                {modules.length}
              </p>
              <p className="text-[11.5px] text-[#E1EFE7]/80">Modules</p>
            </div>
            <div>
              <p className="font-mono-num text-2xl sm:text-[28px] font-bold text-[#FFFEFA] tabular-nums">
                {lessons.length}
              </p>
              <p className="text-[11.5px] text-[#E1EFE7]/80">Cours</p>
            </div>
            <div>
              <p className="font-mono-num text-2xl sm:text-[28px] font-bold text-[#F2D79A] tabular-nums">
                {totalCompleted}
              </p>
              <p className="text-[11.5px] text-[#E1EFE7]/80">Lus</p>
            </div>
          </div>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between text-xs text-[#E1EFE7]/85">
            <span>Progression de lecture</span>
            <span className="font-mono-num font-semibold text-[#F2D79A] tabular-nums">
              {overallPercent}%
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#D4AF6A] to-[#F2D79A] transition-all duration-300"
              style={{ width: `${overallPercent}%` }}
            />
          </div>
        </div>
      </section>

      {/* Quick Resume Last Lesson (effortless 1-tap access) */}
      {lastLesson && !trimmedQuery && (
        <section className="mc-card flex flex-col gap-3 rounded-[22px] border-[var(--gold)]/45 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--gold-ink)] dark:text-[var(--gold)]">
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
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] transition active:scale-[0.98] sm:flex-none"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Lire</span>
            </button>
            <button
              type="button"
              onClick={() => onPracticeLesson(lastLesson)}
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-4 text-xs font-bold text-[var(--ink)] transition active:scale-[0.98] sm:flex-none"
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-[var(--primary)]" />
              <span>Exercices</span>
            </button>
          </div>
        </section>
      )}

      {/* Search Bar (finds BOTH modules AND individual lessons) */}
      <div className="flex items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Chercher un module ou un cours…"
            aria-label="Chercher un module ou un cours"
            className="min-h-[48px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--surface)] pr-10 pl-11 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none transition focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/15"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Effacer la recherche"
              className="absolute top-1/2 right-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-[var(--subtle)] hover:bg-[var(--surface-variant)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <p className="hidden text-xs font-medium text-[var(--subtle)] tabular-nums sm:block">
          {filteredModules.length} module{filteredModules.length > 1 ? 's' : ''}
        </p>
      </div>

      {/* Direct Lesson Matches while searching */}
      {trimmedQuery && matchedLessons.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--subtle)]">
            Cours correspondants ({matchedLessons.length})
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {matchedLessons.map((lesson) => (
              <div
                key={lesson.id}
                className="mc-card flex items-center gap-3 rounded-2xl p-3"
              >
                <button
                  type="button"
                  onClick={() => onOpenLesson(lesson)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-semibold text-[var(--ink)]">
                    {lesson.title}
                  </p>
                  <p className="truncate text-xs text-[var(--subtle)]">
                    {lesson.moduleTitle || 'Module'}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => onPracticeLesson(lesson)}
                  aria-label={`S’entraîner sur ${lesson.title}`}
                  className="flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[var(--primary-soft)] px-2.5 text-[11px] font-bold text-[var(--primary)]"
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  <span>QCM</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Module Cards — crisp 2-column grid with instant Lire + QCM shortcuts */}
      {filteredModules.length === 0 && matchedLessons.length === 0 ? (
        <div className="mc-card rounded-3xl p-10 text-center">
          <p className="font-display text-base font-semibold text-[var(--ink)]">
            {modules.length === 0 ? 'Aucun module publié' : 'Aucun résultat trouvé'}
          </p>
          <p className="mt-1.5 text-sm text-[var(--subtle)]">
            {modules.length === 0
              ? 'Synchronisez pour récupérer le contenu public depuis Firestore.'
              : 'Essayez avec un autre mot-clé.'}
          </p>
        </div>
      ) : filteredModules.length > 0 ? (
        <div className="mx-auto grid max-w-[960px] grid-cols-1 gap-3 sm:grid-cols-2">
          {filteredModules.map((mod) => {
            const counts = lessonCounts.get(mod.id) || { total: 0, done: 0 };
            const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
            return (
              <div
                key={mod.id}
                className="mc-card mc-card-hover flex items-center gap-2 rounded-[22px] p-3.5"
              >
                <button
                  type="button"
                  onClick={() => onOpenModule(mod.id)}
                  className="flex min-w-0 flex-1 items-center gap-3.5 text-left active:scale-[0.99] transition-transform"
                >
                  <ModuleArtwork artworkKey={mod.artworkKey} code={mod.code} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] font-medium text-[var(--subtle)]">
                      <span className="font-mono-num font-bold text-[var(--primary)]">
                        {mod.code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {counts.total} cours
                      </span>
                      {counts.total > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums font-semibold text-[var(--ink)]">{pct}%</span>
                        </>
                      )}
                    </div>
                    <h2 className="mt-0.5 font-display text-[15px] font-bold leading-snug text-[var(--ink)]">
                      {mod.title}
                    </h2>
                    {counts.total > 0 && (
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
                        <div
                          className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                </button>

                {/* Quick 1-tap QCM button right beside the chevron */}
                <div className="flex shrink-0 flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onPracticeModule(mod.id)}
                    aria-label={`Exercices ${mod.title}`}
                    title="Exercices de ce module"
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary)] transition hover:bg-[var(--primary)] hover:text-[var(--on-primary)] active:scale-95"
                  >
                    <ClipboardCheck className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenModule(mod.id)}
                    aria-label={`Ouvrir ${mod.title}`}
                    className="flex h-7 w-9 items-center justify-center rounded-lg text-[var(--subtle)] transition hover:text-[var(--primary)]"
                  >
                    {counts.total > 0 ? (
                      <ArrowRight className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};
