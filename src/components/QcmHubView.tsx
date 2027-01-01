import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Clock,
  FolderOpen,
  History,
  Layers,
  RotateCcw,
  Search,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import type {
  ActiveQuizSession,
  AttemptRecord,
  CourseModule,
  ExamDef,
  Lesson,
  Question,
  QuizDef,
} from '../types';
import type { RecentItem } from '../lib/studentState';
import {
  formatCountdown,
  formatMoroccanGrade,
  formatNumericDateTime,
  shuffleArray,
} from '../lib/sanitize';
import { GlobalSearchBar, type SearchTarget } from './GlobalSearchBar';
import { getModuleTone, ModuleArtwork } from './ModuleArtwork';
import { ConfirmDialog } from './ConfirmDialog';

interface QcmHubViewProps {
  uid?: string;
  modules: CourseModule[];
  lessons?: Lesson[];
  questions: Question[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  attempts: AttemptRecord[];
  isAdmin: boolean;
  recentItems?: RecentItem[];
  mistakeCount?: number;
  onSelectSearchTarget?: (target: SearchTarget) => void;
  onReviewMistakes?: () => void;
  onQuickReview?: () => void;
  onOpenBuilder: (opts?: { moduleId?: string; lessonId?: string }) => void;
  onStartSession: (session: ActiveQuizSession) => void;
}

interface PartitionedQuiz extends QuizDef {
  resolvedQuestions: Question[];
  derivedType: 'QCU' | 'QCM' | 'Mixte' | null;
}

function createdAtMs(val: unknown): number {
  if (typeof val === 'number') return val;
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (
    val &&
    typeof val === 'object' &&
    'seconds' in val &&
    typeof (val as { seconds: number }).seconds === 'number'
  ) {
    return (val as { seconds: number }).seconds * 1000;
  }
  return 0;
}

function inferType(qs: Question[], declared?: string): 'QCU' | 'QCM' | 'Mixte' | null {
  if (declared) {
    const up = declared.trim().toUpperCase();
    if (up === 'QCU' || up === 'QCM' || up === 'MIXTE') return up === 'MIXTE' ? 'Mixte' : up;
  }
  if (qs.length === 0) return null;
  const hasQcu = qs.some((q) => q.questionType === 'QCU');
  const hasQcm = qs.some((q) => q.questionType === 'QCM');
  if (hasQcu && hasQcm) return 'Mixte';
  return hasQcm ? 'QCM' : 'QCU';
}

const SERIES_CHUNK_SIZE = 20;

export const QcmHubView: React.FC<QcmHubViewProps> = ({
  uid = 'anon',
  modules,
  lessons = [],
  questions,
  quizzes,
  exams,
  attempts,
  recentItems = [],
  mistakeCount = 0,
  onSelectSearchTarget,
  onReviewMistakes,
  onQuickReview,
  onOpenBuilder,
  onStartSession,
}) => {
  // Always opens on Tab 1 ("modules")
  const [subTab, setSubTab] = useState<'modules' | 'archive'>('modules');
  const [archiveFilter, setArchiveFilter] = useState<'all' | 'mine' | 'others'>('all');
  const [archiveModuleFilter, setArchiveModuleFilter] = useState<string>('all');
  const [archiveSearch, setArchiveSearch] = useState<string>('');
  const [launcherError, setLauncherError] = useState<string | null>(null);
  const [pendingExam, setPendingExam] = useState<ExamDef | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasUpcomingExam = useMemo(
    () => exams.some((e) => typeof e.scheduledAtMs === 'number' && e.scheduledAtMs > Date.now()),
    [exams]
  );

  useEffect(() => {
    if (!hasUpcomingExam) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasUpcomingExam]);

  const { validQuestions, allSeries, moduleStats } = useMemo(() => {
    const validQs = questions.filter((q) => q.options.length >= 2 && q.correctIndices.length >= 1);
    const qById = new Map<string, Question>();
    const validByModule = new Map<string, Question[]>();
    const modById = new Map<string, CourseModule>(modules.map((m) => [m.id, m]));

    for (const q of validQs) {
      qById.set(q.id, q);
      const key = q.moduleId || '__unassigned__';
      const list = validByModule.get(key) || [];
      list.push(q);
      validByModule.set(key, list);
    }

    const lastAttemptByQuiz = new Map<string, AttemptRecord>();
    for (const att of attempts) {
      if (att.quizId && !lastAttemptByQuiz.has(att.quizId)) {
        lastAttemptByQuiz.set(att.quizId, att);
      }
    }

    const seriesList: PartitionedQuiz[] = [];
    const globalAssignedQIds = new Set<string>();
    const seriesByModule = new Map<string, PartitionedQuiz[]>();

    for (const quiz of quizzes) {
      const seenHere = new Set<string>();
      const resolved: Question[] = [];
      for (const id of quiz.questionIds) {
        if (seenHere.has(id) || globalAssignedQIds.has(id)) continue;
        const found = qById.get(id);
        if (found) {
          seenHere.add(id);
          globalAssignedQIds.add(id);
          resolved.push(found);
        }
      }
      if (resolved.length === 0) continue;

      const modKey = quiz.moduleId || resolved[0]?.moduleId || '__unassigned__';
      const modTitle = quiz.moduleTitle || modById.get(modKey)?.title;
      const item: PartitionedQuiz = {
        ...quiz,
        moduleId: modKey === '__unassigned__' ? quiz.moduleId : modKey,
        moduleTitle: modTitle,
        questionIds: resolved.map((q) => q.id),
        questionCount: resolved.length,
        resolvedQuestions: resolved,
        derivedType: inferType(resolved, quiz.questionType),
      };
      seriesList.push(item);
      const mList = seriesByModule.get(modKey) || [];
      mList.push(item);
      seriesByModule.set(modKey, mList);
    }

    const moduleOrderKeys = [
      ...modules.map((m) => m.id),
      ...Array.from(validByModule.keys()).filter((k) => !modById.has(k)),
    ];

    for (const modKey of moduleOrderKeys) {
      const modQs = validByModule.get(modKey) || [];
      const remaining = modQs
        .filter((q) => !globalAssignedQIds.has(q.id))
        .sort((a, b) => {
          const dt = createdAtMs(a.createdAt) - createdAtMs(b.createdAt);
          if (dt !== 0) return dt;
          return a.id.localeCompare(b.id);
        });

      if (remaining.length === 0) continue;

      const existingCount = (seriesByModule.get(modKey) || []).length;
      const modObj = modById.get(modKey);
      const modTitle = modObj?.title || 'Autres questions';
      const chunkTotal = Math.ceil(remaining.length / SERIES_CHUNK_SIZE);

      for (let i = 0; i < chunkTotal; i++) {
        const slice = remaining.slice(i * SERIES_CHUNK_SIZE, (i + 1) * SERIES_CHUNK_SIZE);
        if (slice.length === 0) continue;
        slice.forEach((q) => globalAssignedQIds.add(q.id));
        const seriesNum = existingCount + i + 1;
        const item: PartitionedQuiz = {
          id: `auto_${modKey}_s${seriesNum}`,
          title: `${modTitle} — Série ${seriesNum}`,
          moduleId: modObj?.id,
          moduleTitle: modTitle,
          questionIds: slice.map((q) => q.id),
          questionCount: slice.length,
          source: 'bank',
          resolvedQuestions: slice,
          derivedType: inferType(slice),
        };
        seriesList.push(item);
        const mList = seriesByModule.get(modKey) || [];
        mList.push(item);
        seriesByModule.set(modKey, mList);
      }
    }

    const qCounts = new Map<string, number>();
    const seriesCountByModule = new Map<string, number>();

    for (const mod of modules) {
      qCounts.set(mod.id, (validByModule.get(mod.id) || []).length);
      seriesCountByModule.set(mod.id, (seriesByModule.get(mod.id) || []).length);
    }

    return {
      validQuestions: validQs,
      allSeries: seriesList,
      moduleStats: {
        qCounts,
        seriesCountByModule,
        lastAttemptByQuiz,
      },
    };
  }, [modules, questions, quizzes, attempts]);

  const moduleTitleMap = useMemo(
    () => new Map(modules.map((m) => [m.id, m.shortTitle || m.title])),
    [modules]
  );

  // Filter user's own past attempts & results
  const filteredAttempts = useMemo(() => {
    const term = archiveSearch.trim().toLowerCase();
    return attempts.filter((att) => {
      if (archiveModuleFilter !== 'all' && att.moduleId !== archiveModuleFilter) return false;
      if (!term) return true;
      const modTitle = att.moduleId ? moduleTitleMap.get(att.moduleId) || '' : '';
      return [att.title, modTitle, att.source].filter(Boolean).join(' ').toLowerCase().includes(term);
    });
  }, [attempts, archiveModuleFilter, archiveSearch, moduleTitleMap]);

  // Filter ready series created by others / admin bank
  const filteredSeries = useMemo(() => {
    const term = archiveSearch.trim().toLowerCase();
    return allSeries.filter((quiz) => {
      if (archiveModuleFilter !== 'all' && quiz.moduleId !== archiveModuleFilter) return false;
      if (!term) return true;
      return [quiz.title, quiz.moduleTitle, quiz.lessonTitle, quiz.derivedType]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  }, [allSeries, archiveModuleFilter, archiveSearch]);

  const archiveFilterActive =
    archiveModuleFilter !== 'all' || Boolean(archiveSearch.trim()) || archiveFilter !== 'all';

  const handleLaunchSavedQuiz = (quiz: PartitionedQuiz) => {
    setLauncherError(null);
    const selected = quiz.resolvedQuestions;
    if (selected.length === 0) {
      setLauncherError('Les questions de cette série ne sont pas encore disponibles hors ligne.');
      return;
    }
    onStartSession({
      id: quiz.id,
      title: quiz.title,
      subtitle: quiz.moduleTitle || quiz.lessonTitle,
      moduleId: quiz.moduleId,
      lessonId: quiz.lessonId,
      source: quiz.source === 'ai' ? 'ai' : 'bank',
      isMockExam: false,
      questions: selected,
      startedAtMs: Date.now(),
    });
  };

  const handleLaunchExam = (exam: ExamDef) => {
    setLauncherError(null);
    const map = new Map(validQuestions.map((q) => [q.id, q]));
    let selected = exam.questionIds
      .map((id) => map.get(id))
      .filter((q): q is Question => Boolean(q));
    if (selected.length === 0 && exam.moduleId) {
      selected = shuffleArray(validQuestions.filter((q) => q.moduleId === exam.moduleId)).slice(
        0,
        exam.questionCount || 30
      );
    }
    if (selected.length === 0) {
      setLauncherError('Les questions de cet examen blanc ne sont pas encore chargées.');
      return;
    }
    onStartSession({
      id: exam.id,
      title: exam.title,
      subtitle: `Examen blanc · ${exam.durationMinutes} min`,
      moduleId: exam.moduleId,
      source: 'exam',
      isMockExam: true,
      durationMinutes: exam.durationMinutes,
      questions: selected,
      startedAtMs: Date.now(),
    });
  };

  return (
    <div data-section="exercices" className="space-y-5 mc-animate-in">
      {/* Clean Header + Icon-Only Global Search */}
      <header className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="min-w-0 flex-1">
          <h1 className="font-editorial text-[29px] sm:text-[34px] font-bold leading-[1.08] text-[var(--ink)]">
            Exercices
          </h1>
          <p className="mt-1 text-xs font-medium text-[var(--muted)] tabular-nums">
            {subTab === 'modules'
              ? `${modules.length} modules · ${validQuestions.length} questions`
              : `${attempts.length} terminé${attempts.length > 1 ? 's' : ''} · ${allSeries.length} série${allSeries.length > 1 ? 's' : ''}`}
          </p>
        </div>

        {onSelectSearchTarget && (
          <GlobalSearchBar
            uid={uid}
            modules={modules}
            lessons={lessons}
            questions={questions}
            quizzes={quizzes}
            recentItems={recentItems}
            onSelectTarget={onSelectSearchTarget}
          />
        )}
      </header>

      {/* Always-Visible 2 Top Tabs (Always opens on Tab 1: Modules) */}
      <div
        role="tablist"
        aria-label="Sections Exercices"
        className="grid grid-cols-2 gap-1 rounded-[16px] border border-[var(--outline)] bg-[var(--surface-variant)]/75 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'modules'}
          onClick={() => setSubTab('modules')}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] text-sm font-bold transition-all duration-150 ${
            subTab === 'modules'
              ? 'bg-[var(--surface)] text-[var(--exercices)] shadow-xs'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          <FolderOpen className="h-4 w-4 shrink-0" strokeWidth={1.9} />
          <span>Modules</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'archive'}
          onClick={() => setSubTab('archive')}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] text-sm font-bold transition-all duration-150 ${
            subTab === 'archive'
              ? 'bg-[var(--surface)] text-[var(--exercices)] shadow-xs'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          <History className="h-4 w-4 shrink-0" strokeWidth={1.9} />
          <span className="truncate">Résultats &amp; Séries</span>
        </button>
      </div>

      {launcherError && (
        <div
          role="alert"
          className="rounded-[14px] border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-4 py-3 text-sm font-medium text-[var(--warning)]"
        >
          {launcherError}
        </div>
      )}

      {subTab === 'modules' ? (
        /* TAB 1: Strictly Modules Only — Colored Framed Cards */
        modules.length === 0 ? (
          <div className="mc-card p-8 text-center text-sm text-[var(--subtle)]">
            Aucun module disponible pour le moment.
          </div>
        ) : (
          <section aria-label="Choisir un module d’exercices">
            <div className="grid grid-cols-2 gap-3 sm:gap-3.5 lg:grid-cols-3">
              {modules.map((mod, idx) => {
                const qCount = moduleStats.qCounts.get(mod.id) || 0;
                const sCount = moduleStats.seriesCountByModule.get(mod.id) || 0;
                const tone = getModuleTone(mod.artworkKey, mod.code, mod.title);
                const chapterNum = String(idx + 1).padStart(2, '0');
                const disabled = qCount === 0;

                if (disabled) {
                  return (
                    <div
                      key={mod.id}
                      aria-disabled="true"
                      className="flex min-h-[126px] cursor-not-allowed flex-col justify-between rounded-[22px] border border-[var(--outline)] bg-[var(--surface-warm)]/60 p-3.5 sm:p-4 opacity-55"
                    >
                      <div className="flex items-center gap-2">
                        <ModuleArtwork
                          artworkKey={mod.artworkKey}
                          code={mod.code}
                          title={mod.title}
                          size="md"
                        />
                        <span className="font-condensed text-[14px] font-extrabold text-[var(--subtle)] tabular-nums">
                          {chapterNum}
                        </span>
                      </div>
                      <div className="mt-3">
                        <h2 className="line-clamp-2 min-h-[38px] text-[14.5px] font-bold leading-snug text-[var(--muted)] sm:text-[15px]">
                          {mod.title}
                        </h2>
                        <p className="mt-1 text-[11.5px] text-[var(--subtle)]">0 question</p>
                      </div>
                    </div>
                  );
                }

                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => onOpenBuilder({ moduleId: mod.id })}
                    style={{ borderColor: tone.border }}
                    className="group relative flex min-h-[126px] flex-col justify-between overflow-hidden rounded-[22px] border-[1.5px] bg-[var(--surface)]/95 p-3.5 sm:p-4 backdrop-blur-sm text-start transition-transform duration-150 active:scale-[0.985]"
                  >
                    <div
                      aria-hidden="true"
                      style={{ backgroundColor: tone.tint }}
                      className="pointer-events-none absolute inset-0"
                    />

                    <div className="relative flex w-full items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <ModuleArtwork
                          artworkKey={mod.artworkKey}
                          code={mod.code}
                          title={mod.title}
                          size="md"
                        />
                        <div className="min-w-0">
                          <span
                            style={{ color: tone.accent }}
                            className="block font-condensed text-[14px] font-extrabold leading-none tabular-nums"
                          >
                            {chapterNum}
                          </span>
                          {mod.code && (
                            <span className="mt-0.5 block truncate font-mono-num text-[10px] font-bold text-[var(--muted)] uppercase">
                              {mod.code}
                            </span>
                          )}
                        </div>
                      </div>

                      <ChevronRight
                        style={{ color: tone.accent }}
                        className="mt-1 h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 rtl:rotate-180"
                        strokeWidth={2}
                      />
                    </div>

                    <div className="relative mt-3 w-full">
                      <h2 className="line-clamp-2 min-h-[38px] text-[14.5px] font-bold leading-snug text-[var(--ink)] sm:min-h-[42px] sm:text-[15.5px]">
                        {mod.title}
                      </h2>
                      <p className="mt-1 truncate text-[11.5px] font-semibold text-[var(--muted)] tabular-nums">
                        {qCount} q.{sCount > 0 ? ` · ${sCount} sér.` : ''}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )
      ) : (
        /* TAB 2: Old Exercises + Results + Created by Others / Ready Series */
        <div className="space-y-4 mc-animate-in">
          {/* Visible Filter Bar: Tout / Mes exercices / Séries des autres */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Filtrer par source"
                className="flex flex-wrap items-center gap-1.5"
              >
                {(
                  [
                    { id: 'all', label: 'Tout' },
                    { id: 'mine', label: `Mes exercices (${attempts.length})` },
                    { id: 'others', label: `Autres / Séries (${allSeries.length})` },
                  ] as const
                ).map((item) => {
                  const active = archiveFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setArchiveFilter(item.id)}
                      aria-pressed={active}
                      className={`min-h-[38px] rounded-[11px] border px-3 text-xs font-bold transition active:scale-[0.97] ${
                        active
                          ? 'border-[var(--exercices)] bg-[var(--exercices)] text-white dark:text-[#140F11]'
                          : 'border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--exercices)]/50'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                {onReviewMistakes && mistakeCount > 0 && (
                  <button
                    type="button"
                    onClick={onReviewMistakes}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-[10px] bg-[var(--mistake-soft)] px-3 text-xs font-bold text-[var(--mistake)] transition hover:opacity-90"
                  >
                    <span>Erreurs ({mistakeCount})</span>
                  </button>
                )}
                {onQuickReview && (
                  <button
                    type="button"
                    onClick={onQuickReview}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-[10px] bg-[var(--exercices-soft)] px-3 text-xs font-bold text-[var(--exercices)] transition hover:opacity-90"
                  >
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>Rapide</span>
                  </button>
                )}
              </div>
            </div>

            {/* Search & Module Filter */}
            <div className="mc-card grid grid-cols-1 gap-2 p-3 sm:grid-cols-12">
              <div className="relative sm:col-span-7">
                <Search
                  className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={archiveSearch}
                  onChange={(e) => setArchiveSearch(e.target.value)}
                  placeholder="Filtrer par titre ou cours…"
                  aria-label="Filtrer les résultats et séries"
                  className="min-h-[40px] w-full rounded-[10px] border border-[var(--outline)] bg-[var(--bg)] pe-8 ps-9 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none focus:border-[var(--exercices)]"
                />
                {archiveSearch && (
                  <button
                    type="button"
                    onClick={() => setArchiveSearch('')}
                    aria-label="Effacer le filtre"
                    className="absolute top-1/2 end-1.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[var(--subtle)] hover:text-[var(--ink)]"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.8} />
                  </button>
                )}
              </div>

              <div className="sm:col-span-5">
                <select
                  aria-label="Filtrer par module"
                  value={archiveModuleFilter}
                  onChange={(e) => setArchiveModuleFilter(e.target.value)}
                  className="min-h-[40px] w-full rounded-[10px] border border-[var(--outline)] bg-[var(--bg)] px-3 text-sm font-medium text-[var(--ink)] outline-none focus:border-[var(--exercices)]"
                >
                  <option value="all">Tous les modules</option>
                  {modules.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code ? `${m.code} — ` : ''}
                      {m.shortTitle || m.title}
                    </option>
                  ))}
                </select>
              </div>

              {archiveFilterActive && (
                <div className="flex justify-end sm:col-span-12">
                  <button
                    type="button"
                    onClick={() => {
                      setArchiveFilter('all');
                      setArchiveModuleFilter('all');
                      setArchiveSearch('');
                    }}
                    className="inline-flex min-h-[30px] items-center gap-1 text-xs font-bold text-[var(--exercices)] hover:underline"
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} />
                    <span>Réinitialiser</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Section A: Mes exercices & résultats (ALWAYS rendered in 'all' or 'mine') */}
          {(archiveFilter === 'all' || archiveFilter === 'mine') && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="font-condensed text-xs font-bold tracking-[0.14em] text-[var(--muted)] uppercase">
                  Mes résultats ({filteredAttempts.length})
                </h2>
              </div>

              {filteredAttempts.length === 0 ? (
                <div className="mc-card p-6 text-center text-sm text-[var(--muted)]">
                  {attempts.length === 0
                    ? 'Aucun exercice terminé pour le moment. Vos notes apparaîtront ici.'
                    : 'Aucun résultat ne correspond à ce filtre.'}
                </div>
              ) : (
                <div className="overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)] divide-y divide-[var(--outline)]">
                  {filteredAttempts.map((att) => {
                    const pct = att.total > 0 ? Math.round((att.score / att.total) * 100) : 0;
                    const numericDt = formatNumericDateTime(att.createdAt);
                    const sourceTag =
                      att.source === 'exam' ? 'Exam.' : att.source === 'ai' ? 'IA' : 'Série';
                    const scoreColorClass =
                      pct >= 80
                        ? 'text-[var(--success)]'
                        : pct >= 55
                        ? 'text-[var(--exercices)]'
                        : pct >= 40
                        ? 'text-[var(--warning)]'
                        : 'text-[var(--mistake)]';

                    return (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() =>
                          onOpenBuilder({
                            moduleId: att.moduleId,
                            lessonId: att.lessonId,
                          })
                        }
                        className="flex min-h-[66px] w-full items-center justify-between gap-3 px-4 py-3 text-start transition hover:bg-[var(--surface-warm)]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-1 text-[14.5px] font-bold text-[var(--ink)]">
                            {att.title}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11.5px] font-medium text-[var(--muted)] tabular-nums">
                            <span className="font-semibold text-[var(--ink)]/75">{sourceTag}</span>
                            <span>·</span>
                            <span>{att.total} q.</span>
                            {numericDt && (
                              <>
                                <span>·</span>
                                <span className="font-mono-num">{numericDt}</span>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="shrink-0 text-right tabular-nums">
                          <p className={`font-mono-num text-[15px] font-extrabold ${scoreColorClass}`}>
                            {formatMoroccanGrade(att.score, att.total)}
                          </p>
                          <p className="font-mono-num text-[11px] font-semibold text-[var(--subtle)]">
                            {pct}% ({att.score}/{att.total})
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Section B: Séries des autres / prêtes + Examens blancs */}
          {(archiveFilter === 'all' || archiveFilter === 'others') && (
            <div className="space-y-4">
              {exams.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-1.5 px-0.5">
                    <Trophy className="h-3.5 w-3.5 text-[var(--gold)]" strokeWidth={2} />
                    <h2 className="font-condensed text-xs font-bold tracking-[0.14em] text-[var(--muted)] uppercase">
                      Examens blancs ({exams.length})
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {exams.map((exam) => {
                      const remainingSec =
                        typeof exam.scheduledAtMs === 'number' && exam.scheduledAtMs > nowMs
                          ? Math.floor((exam.scheduledAtMs - nowMs) / 1000)
                          : 0;
                      return (
                        <button
                          key={exam.id}
                          type="button"
                          onClick={() => setPendingExam(exam)}
                          className="mc-card mc-card-hover flex flex-col justify-between p-4 text-start"
                        >
                          <div>
                            <p className="text-[14.5px] font-bold text-[var(--ink)]">{exam.title}</p>
                            <p className="mt-1 text-xs font-medium text-[var(--muted)] tabular-nums">
                              <strong className="text-[var(--ink)]/80">
                                {exam.moduleTitle || 'Général'}
                              </strong>{' '}
                              · {exam.durationMinutes} min · {exam.questionCount} q.
                            </p>
                            {remainingSec > 0 && (
                              <p className="mt-2 inline-flex items-center gap-1 font-mono-num text-xs font-bold text-[var(--gold-ink)] tabular-nums">
                                <Clock className="h-3.5 w-3.5" strokeWidth={1.9} />
                                <span>{formatCountdown(remainingSec)}</span>
                              </p>
                            )}
                          </div>
                          <span className="mt-3 text-xs font-bold text-[var(--exercices)]">
                            Passer l’examen →
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="space-y-2.5">
                <div className="flex items-center gap-1.5 px-0.5">
                  <Layers className="h-3.5 w-3.5 text-[var(--exercices)]" strokeWidth={2} />
                  <h2 className="font-condensed text-xs font-bold tracking-[0.14em] text-[var(--muted)] uppercase">
                    Séries disponibles ({filteredSeries.length})
                  </h2>
                </div>

                {filteredSeries.length === 0 ? (
                  <div className="mc-card p-6 text-center text-sm text-[var(--muted)]">
                    Aucune série disponible pour ce filtre.
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)] divide-y divide-[var(--outline)]">
                    {filteredSeries.map((quiz) => {
                      const lastAtt = moduleStats.lastAttemptByQuiz.get(quiz.id);
                      const lastNumericDt = lastAtt ? formatNumericDateTime(lastAtt.createdAt) : '';
                      const createdDt = formatNumericDateTime(
                        quiz.resolvedQuestions[0]?.createdAt
                      );

                      return (
                        <button
                          key={quiz.id}
                          type="button"
                          onClick={() => handleLaunchSavedQuiz(quiz)}
                          className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-start transition hover:bg-[var(--surface-warm)]"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-1 text-[14.5px] font-bold text-[var(--ink)]">
                              {quiz.title}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11.5px] font-medium text-[var(--muted)] tabular-nums">
                              {quiz.derivedType && (
                                <span className="font-bold text-[var(--exercices)]">
                                  {quiz.derivedType}
                                </span>
                              )}
                              <span>·</span>
                              <span>{quiz.resolvedQuestions.length} q.</span>
                              {lastNumericDt ? (
                                <>
                                  <span>·</span>
                                  <span className="font-mono-num">{lastNumericDt}</span>
                                </>
                              ) : createdDt ? (
                                <>
                                  <span>·</span>
                                  <span className="font-mono-num">{createdDt}</span>
                                </>
                              ) : null}
                            </p>
                          </div>

                          <div className="shrink-0 text-right">
                            {lastAtt ? (
                              <span className="font-mono-num text-xs font-extrabold text-[var(--success)] tabular-nums">
                                {formatMoroccanGrade(lastAtt.score, lastAtt.total)}
                              </span>
                            ) : (
                              <span className="text-xs font-bold text-[var(--exercices)]">
                                Ouvrir →
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingExam)}
        title="Commencer l’examen ?"
        description={
          pendingExam ? (
            <p>
              <strong className="font-semibold text-[var(--ink)]">
                « {pendingExam.title} »
              </strong>{' '}
              lancera un chronomètre de {pendingExam.durationMinutes} minutes pour{' '}
              {pendingExam.questionCount} questions.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Commencer l’examen"
        intent="primary"
        onCancel={() => setPendingExam(null)}
        onConfirm={() => {
          const exam = pendingExam;
          setPendingExam(null);
          if (exam) handleLaunchExam(exam);
        }}
      />
    </div>
  );
};
