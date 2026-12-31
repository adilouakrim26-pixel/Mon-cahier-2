import React, { useMemo, useState } from 'react';
import { ChevronRight, LayoutGrid, List, Search, X } from 'lucide-react';
import type { CourseModule, LayoutMode, Lesson } from '../types';
import { ModuleArtwork } from './ModuleArtwork';

interface ModulesViewProps {
  modules: CourseModule[];
  lessons: Lesson[];
  completedLessonIds: Set<string>;
  layoutMode: LayoutMode;
  onSetLayoutMode: (mode: LayoutMode) => void;
  onOpenModule: (moduleId: string) => void;
}

export const ModulesView: React.FC<ModulesViewProps> = ({
  modules,
  lessons,
  completedLessonIds,
  layoutMode,
  onSetLayoutMode,
  onOpenModule,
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

  const filteredModules = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return modules;
    return modules.filter((m) => {
      const haystack = [m.code, m.title, m.shortTitle, m.subtitle, ...m.keywords]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [modules, query]);

  return (
    <div className="space-y-6 mc-animate-in">
      {/* Emerald Gradient Hero Banner */}
      <section className="hero-emerald rounded-[28px] p-6 sm:p-8 shadow-md">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold tracking-wide text-[#D4AF6A]">
              Programme IPS1 · ISPITS Maroc
            </p>
            <h1 className="mt-1.5 font-display text-3xl sm:text-[34px] font-bold tracking-tight text-[#FFFEFA] text-balance">
              Vos modules d’étude
            </h1>
            <p className="mt-2 max-w-xl text-sm sm:text-[15px] leading-relaxed text-[#E1EFE7]/90">
              Sélectionnez un module pour parcourir ses polycops, résumés structurés et fiches
              synchronisées hors ligne.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 sm:gap-6 shrink-0 border-t border-white/15 pt-4 sm:border-t-0 sm:pt-0">
            <div>
              <p className="font-mono-num text-2xl sm:text-3xl font-bold text-[#FFFEFA] tabular-nums">
                {modules.length}
              </p>
              <p className="text-xs text-[#E1EFE7]/80">Modules</p>
            </div>
            <div>
              <p className="font-mono-num text-2xl sm:text-3xl font-bold text-[#FFFEFA] tabular-nums">
                {lessons.length}
              </p>
              <p className="text-xs text-[#E1EFE7]/80">Leçons</p>
            </div>
            <div>
              <p className="font-mono-num text-2xl sm:text-3xl font-bold text-[#F2D79A] tabular-nums">
                {totalCompleted}
              </p>
              <p className="text-xs text-[#E1EFE7]/80">Terminées</p>
            </div>
          </div>
        </div>

        {/* Subtle progress bar */}
        <div className="mt-6">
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

      {/* Search & Layout Toggle Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-xl">
          <Search
            className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un module, code ou mot-clé…"
            aria-label="Rechercher un module"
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

        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <p className="text-xs font-medium text-[var(--subtle)] tabular-nums">
            {filteredModules.length} module{filteredModules.length > 1 ? 's' : ''}
          </p>
          <div
            className="inline-flex rounded-2xl border border-[var(--outline-soft)] bg-[var(--surface-variant)] p-1"
            role="group"
            aria-label="Mode d’affichage"
          >
            <button
              type="button"
              onClick={() => onSetLayoutMode('list')}
              aria-pressed={layoutMode === 'list'}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition whitespace-nowrap ${
                layoutMode === 'list'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--subtle)] hover:text-[var(--ink)]'
              }`}
            >
              <List className="h-4 w-4" />
              <span>Liste</span>
            </button>
            <button
              type="button"
              onClick={() => onSetLayoutMode('grid')}
              aria-pressed={layoutMode === 'grid'}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition whitespace-nowrap ${
                layoutMode === 'grid'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'text-[var(--subtle)] hover:text-[var(--ink)]'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
              <span>Grille</span>
            </button>
          </div>
        </div>
      </div>

      {/* Modules List / Grid */}
      {filteredModules.length === 0 ? (
        <div className="mc-card rounded-3xl p-10 text-center">
          <p className="font-display text-base font-semibold text-[var(--ink)]">
            {modules.length === 0 ? 'Aucun module publié' : 'Aucun module trouvé'}
          </p>
          <p className="mt-1.5 text-sm text-[var(--subtle)]">
            {modules.length === 0
              ? 'Synchronisez pour récupérer le contenu public depuis Firestore.'
              : 'Essayez avec un autre terme de recherche.'}
          </p>
        </div>
      ) : layoutMode === 'list' ? (
        /* Default Wide Single-Column List Cards — full titles NEVER truncate mid-word */
        <div className="space-y-3">
          {filteredModules.map((mod) => {
            const counts = lessonCounts.get(mod.id) || { total: 0, done: 0 };
            const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onOpenModule(mod.id)}
                className="mc-card mc-card-hover flex min-h-[86px] w-full items-center gap-4 rounded-[24px] p-4 sm:p-5 text-left"
              >
                <ModuleArtwork artworkKey={mod.artworkKey} code={mod.code} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-[var(--subtle)]">
                    <span className="font-mono-num font-semibold text-[var(--primary)]">
                      {mod.code}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {counts.total} leçon{counts.total > 1 ? 's' : ''}
                    </span>
                    {counts.total > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {counts.done} lue{counts.done > 1 ? 's' : ''} ({pct}%)
                        </span>
                      </>
                    )}
                  </div>
                  <h2 className="mt-1 font-display text-base sm:text-[17px] font-bold leading-snug text-[var(--ink)]">
                    {mod.title}
                  </h2>
                  {mod.subtitle && (
                    <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">
                      {mod.subtitle}
                    </p>
                  )}
                  {counts.total > 0 && (
                    <div className="mt-3 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-[var(--surface-variant)]">
                      <div
                        className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                </div>
                <ChevronRight
                  className="h-5 w-5 shrink-0 text-[var(--subtle)]"
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      ) : (
        /* Grid Mode: 2 columns on Tablet, 3 columns on Desktop */
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredModules.map((mod) => {
            const counts = lessonCounts.get(mod.id) || { total: 0, done: 0 };
            const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onOpenModule(mod.id)}
                className="mc-card mc-card-hover flex h-full flex-col justify-between rounded-[24px] p-5 text-left"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <ModuleArtwork artworkKey={mod.artworkKey} code={mod.code} size="sm" />
                    <span className="font-mono-num text-xs font-semibold text-[var(--primary)]">
                      {mod.code}
                    </span>
                  </div>
                  <h2 className="mt-4 font-display text-base font-bold leading-snug text-[var(--ink)]">
                    {mod.title}
                  </h2>
                  {mod.subtitle && (
                    <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">
                      {mod.subtitle}
                    </p>
                  )}
                </div>

                <div className="mt-5 pt-3 border-t border-[var(--outline-soft)]">
                  <div className="flex items-center justify-between text-xs text-[var(--subtle)] tabular-nums">
                    <span>
                      {counts.total} leçon{counts.total > 1 ? 's' : ''}
                    </span>
                    <span className="font-semibold text-[var(--ink)]">{pct}%</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
                    <div
                      className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
