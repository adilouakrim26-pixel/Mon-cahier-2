import React, { useMemo, useRef, useState } from 'react';
import { BookOpen, Clock, FileCheck2, FolderKanban, Printer, Search, X } from 'lucide-react';
import type { CourseModule, Lesson, QuizDef } from '../types';
import type { RecentItem } from '../lib/studentState';

export type SearchTarget =
  | { kind: 'module'; moduleId: string; title: string }
  | { kind: 'lesson'; lessonId: string; moduleId?: string; title: string }
  | { kind: 'quiz'; quizId: string; moduleId?: string; title: string }
  | { kind: 'polycop'; lessonId?: string; moduleId?: string; title: string };

interface GlobalSearchBarProps {
  modules: CourseModule[];
  lessons: Lesson[];
  quizzes: QuizDef[];
  recentItems: RecentItem[];
  placeholder?: string;
  onSelectTarget: (target: SearchTarget) => void;
}

export const GlobalSearchBar: React.FC<GlobalSearchBarProps> = ({
  modules,
  lessons,
  quizzes,
  recentItems,
  placeholder = 'Rechercher un module, cours, série ou polycop…',
  onSelectTarget,
}) => {
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const moduleMap = useMemo(() => {
    const m = new Map<string, CourseModule>();
    for (const mod of modules) m.set(mod.id, mod);
    return m;
  }, [modules]);

  const trimmed = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!trimmed) return null;
    const modHits = modules
      .filter((m) => [m.code, m.title, m.subtitle, ...m.keywords].filter(Boolean).join(' ').toLowerCase().includes(trimmed))
      .slice(0, 4);
    const lessonHits = lessons
      .filter((l) => [l.title, l.moduleTitle, ...l.keywords].filter(Boolean).join(' ').toLowerCase().includes(trimmed))
      .slice(0, 6);
    const quizHits = quizzes
      .filter((q) => [q.title, q.moduleTitle, q.lessonTitle].filter(Boolean).join(' ').toLowerCase().includes(trimmed))
      .slice(0, 6);
    const polyHits = lessons
      .filter(
        (l) =>
          (Boolean(l.driveUrl) || Boolean(l.chunkCount && l.chunkCount > 0) || l.contentType === 'pdf' || Boolean(l.summaryText)) &&
          [l.title, l.moduleTitle, 'polycop', 'pdf'].filter(Boolean).join(' ').toLowerCase().includes(trimmed)
      )
      .slice(0, 4);
    const total = modHits.length + lessonHits.length + quizHits.length + polyHits.length;
    return { modHits, lessonHits, quizHits, polyHits, total };
  }, [trimmed, modules, lessons, quizzes]);

  const showDropdown = focused && (Boolean(trimmed) || recentItems.length > 0);

  const handlePick = (target: SearchTarget) => {
    setQuery('');
    setFocused(false);
    inputRef.current?.blur();
    onSelectTarget(target);
  };

  return (
    <div className="relative z-30">
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
          strokeWidth={1.8}
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            window.setTimeout(() => setFocused(false), 160);
          }}
          placeholder={placeholder}
          aria-label="Recherche globale"
          className="min-h-[46px] w-full rounded-[14px] border border-[var(--outline)] bg-[var(--surface)] pe-10 ps-10 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] outline-none transition-colors focus:border-[var(--accent)]"
        />
        {query && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            aria-label="Effacer la recherche"
            className="absolute top-1/2 end-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--surface-variant)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        )}
      </div>

      {showDropdown && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="elevation-2 absolute inset-x-0 top-[calc(100%+6px)] max-h-[65vh] overflow-y-auto overscroll-contain rounded-[18px] p-2"
        >
          {!trimmed ? (
            recentItems.length > 0 && (
              <div>
                <p className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                  <Clock className="h-3 w-3" />
                  <span>Récemment utilisé</span>
                </p>
                <div className="space-y-0.5">
                  {recentItems.slice(0, 5).map((item) => (
                    <button
                      key={`${item.kind}_${item.id}`}
                      type="button"
                      onClick={() => {
                        if (item.kind === 'module') handlePick({ kind: 'module', moduleId: item.id, title: item.title });
                        else if (item.kind === 'lesson') handlePick({ kind: 'lesson', lessonId: item.id, title: item.title });
                        else handlePick({ kind: 'quiz', quizId: item.id, title: item.title });
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-sm text-[var(--ink)] transition hover:bg-[var(--surface-variant)]/70"
                    >
                      <span className="min-w-0 truncate font-medium">{item.title}</span>
                      <span className="shrink-0 text-[11px] text-[var(--subtle)]">
                        {item.subtitle || (item.kind === 'lesson' ? 'Cours' : item.kind === 'quiz' ? 'Série' : 'Module')}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )
          ) : results && results.total === 0 ? (
            <div className="px-4 py-6 text-center">
              <p className="text-sm text-[var(--muted)]">
                Aucun résultat pour « {query.trim()} ».
              </p>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                className="mc-btn-secondary mt-3 min-h-[38px] px-3.5 text-xs"
              >
                Effacer la recherche
              </button>
            </div>
          ) : (
            results && (
              <div className="space-y-2">
                {results.modHits.length > 0 && (
                  <div>
                    <p className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                      <FolderKanban className="h-3 w-3" />
                      <span>Modules</span>
                    </p>
                    {results.modHits.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handlePick({ kind: 'module', moduleId: m.id, title: m.title })}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-sm transition hover:bg-[var(--surface-variant)]/70"
                      >
                        <span className="min-w-0 truncate font-semibold text-[var(--ink)]">{m.title}</span>
                        <span className="shrink-0 font-mono-num text-[11px] font-bold text-[var(--primary)]">{m.code}</span>
                      </button>
                    ))}
                  </div>
                )}

                {results.lessonHits.length > 0 && (
                  <div>
                    <p className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                      <BookOpen className="h-3 w-3" />
                      <span>Cours</span>
                    </p>
                    {results.lessonHits.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => handlePick({ kind: 'lesson', lessonId: l.id, moduleId: l.moduleId, title: l.title })}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-sm transition hover:bg-[var(--surface-variant)]/70"
                      >
                        <span className="min-w-0 truncate font-medium text-[var(--ink)]">{l.title}</span>
                        <span className="shrink-0 max-w-[120px] truncate text-[11px] text-[var(--subtle)]">
                          {l.moduleTitle || moduleMap.get(l.moduleId || '')?.code || ''}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {results.quizHits.length > 0 && (
                  <div>
                    <p className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                      <FileCheck2 className="h-3 w-3" />
                      <span>Séries</span>
                    </p>
                    {results.quizHits.map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => handlePick({ kind: 'quiz', quizId: q.id, moduleId: q.moduleId, title: q.title })}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-sm transition hover:bg-[var(--surface-variant)]/70"
                      >
                        <span className="min-w-0 truncate font-medium text-[var(--ink)]">{q.title}</span>
                        <span className="shrink-0 text-[11px] text-[var(--subtle)]">
                          {q.moduleTitle || `${q.questionIds.length} Q`}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {results.polyHits.length > 0 && (
                  <div>
                    <p className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                      <Printer className="h-3 w-3" />
                      <span>Polycop</span>
                    </p>
                    {results.polyHits.map((l) => (
                      <button
                        key={`poly_${l.id}`}
                        type="button"
                        onClick={() => handlePick({ kind: 'polycop', lessonId: l.id, moduleId: l.moduleId, title: l.title })}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-sm transition hover:bg-[var(--surface-variant)]/70"
                      >
                        <span className="min-w-0 truncate font-medium text-[var(--ink)]">{l.title}</span>
                        <span className="shrink-0 text-[11px] text-[var(--subtle)]">
                          {l.moduleTitle || 'Imprimer'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
};
