import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  BookOpen,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FolderKanban,
  HelpCircle,
  Printer,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson, Question, QuizDef } from '../types';
import type { RecentItem } from '../lib/studentState';
import {
  pushRecentSearch,
  readRecentSearches,
  runSmartSearch,
} from '../lib/smartSearch';

export type SearchTarget =
  | { kind: 'module'; moduleId: string; title: string; action?: 'open' | 'practice' }
  | { kind: 'lesson'; lessonId: string; moduleId?: string; title: string; action?: 'read' | 'practice' | 'polycop' }
  | { kind: 'quiz'; quizId: string; moduleId?: string; title: string }
  | { kind: 'polycop'; lessonId?: string; moduleId?: string; title: string }
  | { kind: 'question_focus'; questionId: string; lessonId?: string; moduleId?: string; title: string };

interface GlobalSearchBarProps {
  modules: CourseModule[];
  lessons: Lesson[];
  quizzes: QuizDef[];
  questions?: Question[];
  lessonQuestionCounts?: Map<string, number>;
  recentItems: RecentItem[];
  uid?: string;
  placeholder?: string;
  onSelectTarget: (target: SearchTarget) => void;
}

export const GlobalSearchBar: React.FC<GlobalSearchBarProps> = ({
  modules,
  lessons,
  quizzes,
  questions = [],
  lessonQuestionCounts,
  recentItems,
  uid = 'anon',
  placeholder = 'Rechercher un cours, concept, abréviation ou question…',
  onSelectTarget,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readRecentSearches(uid));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const blurTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setRecentSearches(readRecentSearches(uid));
  }, [uid]);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
      }
    };
  }, []);

  const moduleMap = useMemo(() => {
    const m = new Map<string, CourseModule>();
    for (const mod of modules) m.set(mod.id, mod);
    return m;
  }, [modules]);

  const computedLessonQCounts = useMemo(() => {
    if (lessonQuestionCounts) return lessonQuestionCounts;
    const map = new Map<string, number>();
    for (const q of questions) {
      if (q.lessonId) map.set(q.lessonId, (map.get(q.lessonId) || 0) + 1);
    }
    return map;
  }, [lessonQuestionCounts, questions]);

  const trimmed = query.trim();

  const results = useMemo(() => {
    if (!trimmed) return null;
    return runSmartSearch({
      query: trimmed,
      modules,
      lessons,
      quizzes,
      questions,
    });
  }, [trimmed, modules, lessons, quizzes, questions]);

  const showDropdown =
    expanded &&
    focused &&
    (Boolean(trimmed) || recentItems.length > 0 || recentSearches.length > 0);

  const openAndFocusSearch = () => {
    if (blurTimerRef.current !== null) {
      window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
    flushSync(() => {
      setExpanded(true);
      setFocused(true);
    });
    inputRef.current?.focus();
  };

  const collapseSearch = () => {
    if (blurTimerRef.current !== null) {
      window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
    setQuery('');
    setFocused(false);
    setExpanded(false);
    inputRef.current?.blur();
  };

  const handlePick = (target: SearchTarget) => {
    if (trimmed.length >= 2) {
      setRecentSearches(pushRecentSearch(uid, trimmed));
    }
    collapseSearch();
    onSelectTarget(target);
  };

  return (
    <div
      className={`relative z-30 ${
        expanded ? 'w-full basis-full animate-[mcFadeSlideUp_160ms_cubic-bezier(0.22,1,0.36,1)_both]' : 'inline-flex shrink-0'
      }`}
    >
      {!expanded ? (
        <button
          type="button"
          onClick={openAndFocusSearch}
          aria-label="Rechercher"
          title="Rechercher"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--outline)] bg-[var(--surface)] text-[var(--primary)] shadow-xs transition duration-150 hover:border-[var(--primary)] hover:bg-[var(--surface-warm)] active:scale-95"
        >
          <Search className="h-[19px] w-[19px]" strokeWidth={2.1} aria-hidden="true" />
        </button>
      ) : (
        <div className="relative w-full">
          <Search
            className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-[var(--primary)]"
            strokeWidth={2}
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => {
              if (blurTimerRef.current !== null) {
                window.clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
              }
              setFocused(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                collapseSearch();
              }
            }}
            onBlur={() => {
              blurTimerRef.current = window.setTimeout(() => {
                setFocused(false);
                if (!inputRef.current?.value.trim()) {
                  setExpanded(false);
                }
              }, 180);
            }}
            placeholder={placeholder}
            aria-label="Recherche globale"
            className="min-h-[48px] w-full rounded-[16px] border-2 border-[var(--primary)]/50 bg-[var(--surface)] pe-10 ps-10 text-sm font-medium text-[var(--ink)] placeholder:text-[var(--muted)] shadow-[var(--shadow-float)] outline-none transition-all focus:border-[var(--primary)]"
          />
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (query) {
                setQuery('');
                inputRef.current?.focus();
              } else {
                collapseSearch();
              }
            }}
            aria-label={query ? 'Effacer la recherche' : 'Fermer la recherche'}
            className="absolute top-1/2 end-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--surface-variant)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>
      )}

      {showDropdown && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="elevation-2 absolute inset-x-0 top-[calc(100%+8px)] max-h-[68vh] overflow-y-auto overscroll-contain rounded-[20px] p-3"
        >
          {!trimmed ? (
            <div className="space-y-2.5">
              {recentSearches.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                    <Search className="h-3 w-3" />
                    <span>Dernières recherches</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5 px-1.5 pb-1">
                    {recentSearches.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => {
                          setQuery(term);
                          inputRef.current?.focus();
                        }}
                        className="rounded-lg border border-[var(--outline)] bg-[var(--bg)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--primary)]"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {recentItems.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                    <Clock className="h-3 w-3" />
                    <span>Récemment ouvert</span>
                  </p>
                  <div className="space-y-0.5">
                    {recentItems.slice(0, 5).map((item) => (
                      <button
                        key={`${item.kind}_${item.id}`}
                        type="button"
                        onClick={() => {
                          if (item.kind === 'module') handlePick({ kind: 'module', moduleId: item.id, title: item.title });
                          else if (item.kind === 'lesson') handlePick({ kind: 'lesson', lessonId: item.id, title: item.title, action: 'read' });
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
              )}
            </div>
          ) : results && results.total === 0 ? (
            <div className="space-y-3 px-3 py-4 text-center">
              <p className="text-sm font-medium text-[var(--muted)]">
                Aucun résultat exact pour « {trimmed} ».
              </p>

              {results.suggestedTerms.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[var(--subtle)]">
                    Mots proches disponibles :
                  </p>
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {results.suggestedTerms.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => setQuery(term)}
                        className="rounded-lg border border-[var(--outline)] bg-[var(--bg)] px-2.5 py-1 text-xs font-semibold text-[var(--primary)] hover:border-[var(--primary)]"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.suggestedModules.length > 0 && (
                <div className="space-y-1.5 border-t border-[var(--outline-soft)] pt-2.5">
                  <p className="text-[11px] font-semibold text-[var(--subtle)]">
                    Modules suggérés :
                  </p>
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {results.suggestedModules.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handlePick({ kind: 'module', moduleId: m.id, title: m.title })}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--primary)]"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>{m.shortTitle || m.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            results && (
              <div className="space-y-2.5">
                {results.lessonHits.length > 0 && (
                  <div>
                    <p className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                      <BookOpen className="h-3 w-3" />
                      <span>Cours & Résumés</span>
                    </p>
                    <div className="space-y-1">
                      {results.lessonHits.map((l) => {
                        const qCount = computedLessonQCounts.get(l.id) || 0;
                        const printable = Boolean(
                          l.driveUrl || (l.chunkCount && l.chunkCount > 0) || l.contentType === 'pdf' || l.summaryText
                        );
                        return (
                          <div
                            key={l.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition hover:bg-[var(--surface-variant)]/55"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                handlePick({
                                  kind: 'lesson',
                                  lessonId: l.id,
                                  moduleId: l.moduleId,
                                  title: l.title,
                                  action: 'read',
                                })
                              }
                              className="min-w-0 flex-1 text-start"
                            >
                              <p className="truncate text-sm font-semibold text-[var(--ink)]">{l.title}</p>
                              <p className="truncate text-[11px] text-[var(--subtle)]">
                                {l.moduleTitle || moduleMap.get(l.moduleId || '')?.code || 'Cours'}
                              </p>
                            </button>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  handlePick({
                                    kind: 'lesson',
                                    lessonId: l.id,
                                    moduleId: l.moduleId,
                                    title: l.title,
                                    action: 'read',
                                  })
                                }
                                className="rounded-lg bg-[var(--cours-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--cours)]"
                              >
                                Lire
                              </button>
                              {qCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handlePick({
                                      kind: 'lesson',
                                      lessonId: l.id,
                                      moduleId: l.moduleId,
                                      title: l.title,
                                      action: 'practice',
                                    })
                                  }
                                  className="rounded-lg bg-[var(--exercices-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--exercices)]"
                                >
                                  S’entraîner
                                </button>
                              )}
                              {printable && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handlePick({
                                      kind: 'polycop',
                                      lessonId: l.id,
                                      moduleId: l.moduleId,
                                      title: l.title,
                                    })
                                  }
                                  aria-label={`Imprimer ou télécharger ${l.title}`}
                                  title="Polycop / Télécharger"
                                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--outline)] bg-[var(--bg)] text-[var(--polycop)]"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {results.modHits.length > 0 && (
                  <div>
                    <p className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                      <FolderKanban className="h-3 w-3" />
                      <span>Modules</span>
                    </p>
                    {results.modHits.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition hover:bg-[var(--surface-variant)]/55"
                      >
                        <button
                          type="button"
                          onClick={() => handlePick({ kind: 'module', moduleId: m.id, title: m.title, action: 'open' })}
                          className="min-w-0 flex-1 text-start"
                        >
                          <p className="truncate text-sm font-semibold text-[var(--ink)]">{m.title}</p>
                          <p className="font-mono-num text-[11px] font-bold text-[var(--primary)]">{m.code}</p>
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handlePick({ kind: 'module', moduleId: m.id, title: m.title, action: 'open' })}
                            className="rounded-lg bg-[var(--cours-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--cours)]"
                          >
                            Lire
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePick({ kind: 'module', moduleId: m.id, title: m.title, action: 'practice' })}
                            className="rounded-lg bg-[var(--exercices-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--exercices)]"
                          >
                            QCM
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {results.questionHits.length > 0 && (
                  <div>
                    <p className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                      <HelpCircle className="h-3 w-3" />
                      <span>Questions & Concepts</span>
                    </p>
                    {results.questionHits.map(({ question: q }) => (
                      <div
                        key={q.id}
                        className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition hover:bg-[var(--surface-variant)]/55"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            handlePick({
                              kind: 'question_focus',
                              questionId: q.id,
                              lessonId: q.lessonId,
                              moduleId: q.moduleId,
                              title: q.lessonTitle || q.moduleTitle || 'Question ciblée',
                            })
                          }
                          className="min-w-0 flex-1 text-start"
                        >
                          <p className="line-clamp-1 text-xs font-semibold text-[var(--ink)]">{q.prompt}</p>
                          <p className="truncate text-[10.5px] text-[var(--subtle)]">
                            {q.lessonTitle || q.moduleTitle || q.questionType}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handlePick({
                              kind: 'question_focus',
                              questionId: q.id,
                              lessonId: q.lessonId,
                              moduleId: q.moduleId,
                              title: q.lessonTitle || q.moduleTitle || 'Question ciblée',
                            })
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--exercices-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--exercices)]"
                        >
                          <ClipboardCheck className="h-3 w-3" />
                          <span>Tester</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {results.quizHits.length > 0 && (
                  <div>
                    <p className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                      <FileCheck2 className="h-3 w-3" />
                      <span>Séries prêtes</span>
                    </p>
                    {results.quizHits.map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => handlePick({ kind: 'quiz', quizId: q.id, moduleId: q.moduleId, title: q.title })}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-sm transition hover:bg-[var(--surface-variant)]/70"
                      >
                        <span className="min-w-0 truncate font-medium text-[var(--ink)]">{q.title}</span>
                        <span className="shrink-0 rounded-lg bg-[var(--exercices-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--exercices)]">
                          Lancer
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {results.polyHits.length > 0 && results.lessonHits.length === 0 && (
                  <div>
                    <p className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[var(--subtle)] uppercase">
                      <Printer className="h-3 w-3" />
                      <span>Polycop à imprimer</span>
                    </p>
                    {results.polyHits.map((l) => (
                      <button
                        key={`poly_${l.id}`}
                        type="button"
                        onClick={() => handlePick({ kind: 'polycop', lessonId: l.id, moduleId: l.moduleId, title: l.title })}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-sm transition hover:bg-[var(--surface-variant)]/70"
                      >
                        <span className="min-w-0 truncate font-medium text-[var(--ink)]">{l.title}</span>
                        <span className="shrink-0 rounded-lg bg-[var(--polycop-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--polycop)]">
                          Télécharger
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
