import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  Clock,
  GraduationCap,
  History,
  ListChecks,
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
  Difficulty,
  ExamDef,
  Lesson,
  Question,
  QuizDef,
} from '../types';
import type { RecentItem } from '../lib/studentState';
import { formatCountdown, formatDateFr, formatMoroccanGrade, shuffleArray } from '../lib/sanitize';
import { GlobalSearchBar, type SearchTarget } from './GlobalSearchBar';
import { ModuleArtwork } from './ModuleArtwork';
import { ConfirmDialog } from './ConfirmDialog';

interface QcmHubViewProps {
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
  derivedDifficulty: Difficulty | null;
  isAutoRemainder?: boolean;
}

function createdAtMs(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (val && typeof val === 'object' && 'seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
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

function inferDifficulty(qs: Question[], declared?: string): Difficulty | null {
  if (declared === 'Facile' || declared === 'Moyen' || declared === 'Difficile') return declared;
  if (qs.length === 0) return null;
  const counts: Record<Difficulty, number> = { Facile: 0, Moyen: 0, Difficile: 0 };
  for (const q of qs) {
    if (q.difficulty === 'Facile' || q.difficulty === 'Moyen' || q.difficulty === 'Difficile') {
      counts[q.difficulty] += 1;
    }
  }
  const best = (['Moyen', 'Facile', 'Difficile'] as Difficulty[]).sort((a, b) => counts[b] - counts[a])[0];
  return counts[best] > 0 ? best : null;
}

function formatSeriesBreakdown(sizes: number[]): string {
  if (sizes.length === 0) return '';
  const map = new Map<number, number>();
  for (const s of sizes) {
    map.set(s, (map.get(s) || 0) + 1);
  }
  // Show larger chunk sizes first (e.g., "45 × 20 + 1 × 10")
  return Array.from(map.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([size, count]) => `${count} × ${size}`)
    .join(' + ');
}

const SERIES_CHUNK_SIZE = 20;

export const QcmHubView: React.FC<QcmHubViewProps> = ({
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
  const [subTab, setSubTab] = useState<'modules' | 'exams'>('modules');
  const [launcherError, setLauncherError] = useState<string | null>(null);
  const [pendingExam, setPendingExam] = useState<ExamDef | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Ready series filters
  const [seriesModuleFilter, setSeriesModuleFilter] = useState<string>('all');
  const [seriesDiffFilter, setSeriesDiffFilter] = useState<string>('all');
  const [seriesSearch, setSeriesSearch] = useState<string>('');

  const effectiveSubTab = exams.length > 0 ? subTab : 'modules';

  const hasUpcomingExam = useMemo(
    () => exams.some((e) => typeof e.scheduledAtMs === 'number' && e.scheduledAtMs > Date.now()),
    [exams]
  );

  useEffect(() => {
    if (!hasUpcomingExam) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasUpcomingExam]);

  /**
   * Complete, non-overlapping, zero-loss series partitioning:
   * - Uses valid questions (options >= 2 && correctIndices >= 1).
   * - Honors existing saved Firestore quizzes (deduplicating question overlap).
   * - Automatically chunks any uncovered/remainder questions per module into size 20 (+ final partial series)
   *   so EVERY single question is reachable in a series (e.g. 910 -> 45×20 + 1×10 = 46 séries).
   */
  const {
    validQuestions,
    allSeries,
    moduleStats,
    totalQuestionsCoveredInSeries,
  } = useMemo(() => {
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

    const lastAttemptByModule = new Map<string, AttemptRecord>();
    const lastAttemptByQuiz = new Map<string, AttemptRecord>();
    for (const att of attempts) {
      if (att.moduleId && !lastAttemptByModule.has(att.moduleId)) {
        lastAttemptByModule.set(att.moduleId, att);
      }
      if (att.quizId && !lastAttemptByQuiz.has(att.quizId)) {
        lastAttemptByQuiz.set(att.quizId, att);
      }
    }

    const seriesList: PartitionedQuiz[] = [];
    const globalAssignedQIds = new Set<string>();
    const seriesByModule = new Map<string, PartitionedQuiz[]>();

    // 1) Keep saved Firestore quizzes with unique resolved questions (no duplicates, no empty quizzes)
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
        derivedDifficulty: inferDifficulty(resolved, quiz.difficulty),
      };
      seriesList.push(item);
      const mList = seriesByModule.get(modKey) || [];
      mList.push(item);
      seriesByModule.set(modKey, mList);
    }

    // 2) Partition ANY remaining uncovered valid questions per module in deterministic order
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
          derivedDifficulty: inferDifficulty(slice),
          isAutoRemainder: true,
        };
        seriesList.push(item);
        const mList = seriesByModule.get(modKey) || [];
        mList.push(item);
        seriesByModule.set(modKey, mList);
      }
    }

    const qCounts = new Map<string, number>();
    const seriesCountByModule = new Map<string, number>();
    const breakdownByModule = new Map<string, string>();

    for (const mod of modules) {
      const qCount = (validByModule.get(mod.id) || []).length;
      const mSeries = seriesByModule.get(mod.id) || [];
      qCounts.set(mod.id, qCount);
      seriesCountByModule.set(mod.id, mSeries.length);
      if (mSeries.length > 0) {
        breakdownByModule.set(
          mod.id,
          formatSeriesBreakdown(mSeries.map((s) => s.resolvedQuestions.length))
        );
      }
    }

    const totalCovered = seriesList.reduce((acc, s) => acc + s.resolvedQuestions.length, 0);

    return {
      validQuestions: validQs,
      allSeries: seriesList,
      moduleStats: {
        qCounts,
        seriesCountByModule,
        breakdownByModule,
        lastAttemptByModule,
        lastAttemptByQuiz,
      },
      totalQuestionsCoveredInSeries: totalCovered,
    };
  }, [modules, questions, quizzes, attempts]);

  // Filtered ready series (Module + Difficulty + Search)
  const filteredSeries = useMemo(() => {
    const term = seriesSearch.trim().toLowerCase();
    return allSeries.filter((quiz) => {
      if (seriesModuleFilter !== 'all' && quiz.moduleId !== seriesModuleFilter) return false;
      if (seriesDiffFilter !== 'all' && quiz.derivedDifficulty !== seriesDiffFilter) return false;
      if (!term) return true;
      const haystack = [quiz.title, quiz.moduleTitle, quiz.lessonTitle, quiz.derivedType, quiz.derivedDifficulty]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [allSeries, seriesModuleFilter, seriesDiffFilter, seriesSearch]);

  const seriesFilterActive =
    seriesModuleFilter !== 'all' || seriesDiffFilter !== 'all' || Boolean(seriesSearch.trim());

  const resetSeriesFilters = () => {
    setSeriesModuleFilter('all');
    setSeriesDiffFilter('all');
    setSeriesSearch('');
  };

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
    let selected = exam.questionIds.map((id) => map.get(id)).filter((q): q is Question => Boolean(q));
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

  const difficultyBadgeClass = (diff: Difficulty) =>
    diff === 'Facile'
      ? 'bg-[var(--success-soft)] text-[var(--success)]'
      : diff === 'Difficile'
      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
      : 'bg-[var(--warning-soft)] text-[var(--warning)]';

  return (
    <div className="space-y-5 mc-animate-in">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-[28px] sm:text-[34px] font-bold leading-tight text-[var(--ink)]">
            {exams.length > 0 ? 'Exercices & Examens' : 'Exercices'}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {exams.length > 0
              ? 'Entraînement personnalisé, séries prêtes et examens blancs corrigés.'
              : 'Entraînement personnalisé par module ou séries prêtes à commencer.'}
          </p>
        </div>
      </div>

      {/* Segmented Switcher ONLY when at least 1 exam exists */}
      {exams.length > 0 && (
        <div className="grid grid-cols-2 gap-1.5 rounded-[22px] border border-[var(--outline-soft)] bg-[var(--surface-variant)]/75 p-1.5">
          <button
            type="button"
            onClick={() => setSubTab('modules')}
            aria-pressed={effectiveSubTab === 'modules'}
            className={`flex min-h-[46px] items-center justify-center gap-2 rounded-[16px] text-sm font-semibold transition ${
              effectiveSubTab === 'modules'
                ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                : 'text-[var(--subtle)] hover:text-[var(--ink)]'
            }`}
          >
            <ListChecks className="h-4 w-4" />
            <span className="tabular-nums">Entraînement ({modules.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('exams')}
            aria-pressed={effectiveSubTab === 'exams'}
            className={`flex min-h-[46px] items-center justify-center gap-2 rounded-[16px] text-sm font-semibold transition ${
              effectiveSubTab === 'exams'
                ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                : 'text-[var(--subtle)] hover:text-[var(--ink)]'
            }`}
          >
            <GraduationCap className="h-4 w-4" />
            <span className="tabular-nums">Examens ({exams.length})</span>
          </button>
        </div>
      )}

      {/* Compact Summary Strip (strictly "questions", zero Admin label for anyone) */}
      <section className="hero-emerald rounded-[20px] px-4 py-3 sm:px-5 sm:py-3.5 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="font-editorial text-lg font-bold text-[#FFFEFA] sm:text-xl">
              {effectiveSubTab === 'modules' ? 'Entraînement & Séries' : 'Examens blancs'}
            </h2>
            <p className="text-xs text-[#E1EFE7]/85">
              {effectiveSubTab === 'modules'
                ? 'QCU : 1 bonne réponse · QCM : plusieurs bonnes réponses.'
                : 'Simulez les conditions réelles avec chronomètre et note sur /20.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[#E4F1EC] tabular-nums shrink-0">
            <span>
              <strong className="font-mono-num text-sm font-bold text-[#F2D79A]">
                {allSeries.length}
              </strong>{' '}
              {allSeries.length > 1 ? 'séries prêtes' : 'série prête'}
            </span>
            {exams.length > 0 && (
              <>
                <span aria-hidden="true" className="opacity-50">
                  ·
                </span>
                <span>
                  <strong className="font-mono-num text-sm font-bold text-[#FFFEFA]">
                    {exams.length}
                  </strong>{' '}
                  {exams.length > 1 ? 'examens' : 'examen'}
                </span>
              </>
            )}
            <span>
              <span aria-hidden="true" className="me-3 opacity-50">
                ·
              </span>
              <strong className="font-mono-num text-sm font-bold text-[#52E588]">
                {totalQuestionsCoveredInSeries}
              </strong>{' '}
              questions disponibles
            </span>
          </div>
        </div>
      </section>

      {/* Unified Search */}
      {onSelectSearchTarget && (
        <GlobalSearchBar
          modules={modules}
          lessons={lessons}
          quizzes={quizzes}
          recentItems={recentItems}
          onSelectTarget={onSelectSearchTarget}
        />
      )}

      {/* Mistakes Bank & Quick 1-Tap Review Strip */}
      {(onReviewMistakes || onQuickReview) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {onReviewMistakes && (
            <div className="mc-card flex items-center justify-between gap-3 rounded-[20px] px-4 py-3.5">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--subtle)] uppercase tracking-wide">
                  Mes erreurs
                </p>
                {mistakeCount > 0 ? (
                  <p className="mt-0.5 text-sm font-bold text-[var(--ink)] tabular-nums">
                    {mistakeCount} question{mistakeCount > 1 ? 's' : ''} à revoir
                  </p>
                ) : (
                  <p className="mt-0.5 text-sm font-semibold text-[var(--success)]">
                    Aucune erreur enregistrée — bravo !
                  </p>
                )}
              </div>
              {mistakeCount > 0 && (
                <button
                  type="button"
                  onClick={onReviewMistakes}
                  className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl bg-[var(--danger)] px-3.5 text-xs font-bold text-white transition active:scale-95"
                >
                  Réviser
                </button>
              )}
            </div>
          )}

          {onQuickReview && (
            <div className="mc-card flex items-center justify-between gap-3 rounded-[20px] px-4 py-3.5">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--subtle)] uppercase tracking-wide">
                  Révision rapide
                </p>
                <p className="mt-0.5 text-sm font-semibold text-[var(--ink)]">
                  Série ciblée de 20 questions
                </p>
              </div>
              <button
                type="button"
                onClick={onQuickReview}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[var(--primary)] px-3.5 text-xs font-bold text-[var(--on-primary)] transition active:scale-95"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Lancer</span>
              </button>
            </div>
          )}
        </div>
      )}

      {launcherError && (
        <div
          role="alert"
          className="rounded-2xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] px-4 py-3 text-sm font-medium text-[var(--warning)]"
        >
          {launcherError}
        </div>
      )}

      {effectiveSubTab === 'modules' ? (
        <>
          {/* 1. Entraînement personnalisé */}
          <section className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--ink)]">
                  Entraînement personnalisé
                </h3>
                <p className="text-xs text-[var(--subtle)]">
                  Choisissez le module, le cours, le nombre et le type de questions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenBuilder()}
                disabled={validQuestions.length === 0}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-2xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] shadow-sm transition active:scale-[0.985] hover:opacity-93 disabled:opacity-45 whitespace-nowrap sm:text-sm"
              >
                Créer un entraînement
              </button>
            </div>

            {modules.length === 0 ? (
              <div className="mc-card rounded-3xl p-8 text-center text-sm text-[var(--subtle)]">
                Aucun module disponible pour le moment.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {modules.map((mod) => {
                  const qCount = moduleStats.qCounts.get(mod.id) || 0;
                  const sCount = moduleStats.seriesCountByModule.get(mod.id) || 0;
                  const breakdown = moduleStats.breakdownByModule.get(mod.id) || '';
                  const lastAtt = moduleStats.lastAttemptByModule.get(mod.id);
                  const lastPct =
                    lastAtt && lastAtt.total > 0
                      ? Math.round((lastAtt.score / lastAtt.total) * 100)
                      : null;

                  // Empty module: clearly visible but visually disabled, NO arrow, NOT clickable
                  if (qCount === 0) {
                    return (
                      <div
                        key={mod.id}
                        aria-disabled="true"
                        className="flex min-h-[88px] w-full cursor-not-allowed items-center gap-3.5 rounded-[22px] border border-dashed border-[var(--outline)] bg-[var(--surface)]/55 p-4 text-start opacity-70"
                      >
                        <div className="opacity-65">
                          <ModuleArtwork
                            artworkKey={mod.artworkKey}
                            code={mod.code}
                            title={mod.title}
                            size="sm"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="font-display text-[15px] font-bold leading-snug text-[var(--muted)] break-words">
                            {mod.title}
                          </h4>
                          <span className="mt-1.5 inline-flex items-center rounded-lg bg-[var(--surface-variant)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--subtle)]">
                            Aucune question pour le moment
                          </span>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => onOpenBuilder({ moduleId: mod.id })}
                      className="mc-card mc-card-hover flex min-h-[96px] w-full items-center gap-3.5 rounded-[22px] p-4 text-start"
                    >
                      <ModuleArtwork
                        artworkKey={mod.artworkKey}
                        code={mod.code}
                        title={mod.title}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <h4 className="font-display text-[15px] font-bold leading-snug text-[var(--ink)] break-words">
                          {mod.title}
                        </h4>
                        <p className="mt-1 text-xs font-medium text-[var(--muted)] tabular-nums">
                          {sCount} série{sCount > 1 ? 's' : ''} · {qCount} question{qCount > 1 ? 's' : ''}
                        </p>
                        {breakdown && (
                          <p className="mt-0.5 font-mono-num text-[11px] text-[var(--subtle)] tabular-nums">
                            {breakdown}
                          </p>
                        )}
                        <p
                          className={`mt-1 text-[11.5px] font-semibold tabular-nums ${
                            lastAtt
                              ? lastPct !== null && lastPct >= 60
                                ? 'text-[var(--success)]'
                                : lastPct !== null && lastPct >= 40
                                ? 'text-[var(--warning)]'
                                : 'text-[var(--danger)]'
                              : 'text-[var(--subtle)]'
                          }`}
                        >
                          {lastAtt
                            ? `Dernière note : ${formatMoroccanGrade(lastAtt.score, lastAtt.total)} (${lastPct}%)`
                            : 'Pas encore de tentative'}
                        </p>
                      </div>
                      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/10 text-[var(--primary)]">
                        <ChevronRight className="h-5 w-5 rtl:rotate-180" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2. Séries prêtes with Module, Difficulty & Search filters */}
          {allSeries.length > 0 && (
            <section className="space-y-3 pt-1">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
                  <div>
                    <h3 className="font-display text-base font-bold text-[var(--ink)]">
                      Séries prêtes
                    </h3>
                    <p className="text-xs text-[var(--subtle)]">
                      Toutes les questions réparties sans perte ni doublon.
                    </p>
                  </div>
                </div>
                <span className="font-mono-num text-xs font-bold text-[var(--primary)] tabular-nums">
                  {filteredSeries.length} / {allSeries.length} série{allSeries.length > 1 ? 's' : ''}
                </span>
              </div>

              {/* Filter Toolbar */}
              <div className="mc-card grid grid-cols-1 gap-2.5 rounded-2xl p-3 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-5">
                  <label
                    htmlFor="series-search"
                    className="mb-1 block text-[11px] font-semibold text-[var(--subtle)]"
                  >
                    Recherche
                  </label>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]"
                      aria-hidden="true"
                    />
                    <input
                      id="series-search"
                      type="search"
                      value={seriesSearch}
                      onChange={(e) => setSeriesSearch(e.target.value)}
                      placeholder="Rechercher une série…"
                      className="min-h-[42px] w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] pe-9 ps-9 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none focus:border-[var(--primary)]"
                    />
                    {seriesSearch && (
                      <button
                        type="button"
                        onClick={() => setSeriesSearch('')}
                        aria-label="Effacer la recherche"
                        className="absolute top-1/2 end-1.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--subtle)] hover:text-[var(--ink)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="series-module-filter"
                    className="mb-1 block text-[11px] font-semibold text-[var(--subtle)]"
                  >
                    Module
                  </label>
                  <select
                    id="series-module-filter"
                    value={seriesModuleFilter}
                    onChange={(e) => setSeriesModuleFilter(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-3 text-sm font-medium text-[var(--ink)] outline-none focus:border-[var(--primary)]"
                  >
                    <option value="all">Tous les modules</option>
                    {modules
                      .filter((m) => (moduleStats.seriesCountByModule.get(m.id) || 0) > 0)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.code} — {m.title} ({moduleStats.seriesCountByModule.get(m.id)})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label
                    htmlFor="series-diff-filter"
                    className="mb-1 block text-[11px] font-semibold text-[var(--subtle)]"
                  >
                    Difficulté
                  </label>
                  <select
                    id="series-diff-filter"
                    value={seriesDiffFilter}
                    onChange={(e) => setSeriesDiffFilter(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-3 text-sm font-medium text-[var(--ink)] outline-none focus:border-[var(--primary)]"
                  >
                    <option value="all">Toutes</option>
                    <option value="Facile">Facile</option>
                    <option value="Moyen">Moyen</option>
                    <option value="Difficile">Difficile</option>
                  </select>
                </div>

                {seriesFilterActive && (
                  <div className="flex justify-end sm:col-span-12">
                    <button
                      type="button"
                      onClick={resetSeriesFilters}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-[var(--primary)] hover:bg-[var(--primary-soft)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Réinitialiser les filtres</span>
                    </button>
                  </div>
                )}
              </div>

              {filteredSeries.length === 0 ? (
                <div className="mc-card rounded-2xl p-8 text-center">
                  <p className="text-sm font-semibold text-[var(--ink)]">
                    Aucune série ne correspond à vos filtres.
                  </p>
                  <button
                    type="button"
                    onClick={resetSeriesFilters}
                    className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Réinitialiser les filtres</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredSeries.map((quiz) => {
                    const lastAtt = moduleStats.lastAttemptByQuiz.get(quiz.id);
                    const lastDate = lastAtt ? formatDateFr(lastAtt.createdAt) : '';
                    const showModMeta =
                      quiz.moduleTitle &&
                      !quiz.title.toLowerCase().includes(quiz.moduleTitle.toLowerCase());
                    const metaParts: string[] = [];
                    if (showModMeta && quiz.moduleTitle) metaParts.push(quiz.moduleTitle);
                    if (quiz.lessonTitle && quiz.lessonTitle !== quiz.title) {
                      metaParts.push(quiz.lessonTitle);
                    }

                    return (
                      <button
                        key={quiz.id}
                        type="button"
                        onClick={() => handleLaunchSavedQuiz(quiz)}
                        className="mc-card mc-card-hover flex h-full flex-col justify-between rounded-[22px] p-4 text-start"
                      >
                        <div>
                          {metaParts.length > 0 && (
                            <p className="line-clamp-2 text-xs leading-snug text-[var(--subtle)]">
                              {metaParts.join(' · ')}
                            </p>
                          )}
                          <h4 className="mt-1 font-display text-[15px] font-bold leading-snug text-[var(--ink)] break-words">
                            {quiz.title}
                          </h4>
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                            {quiz.derivedType && (
                              <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary)]">
                                {quiz.derivedType}
                              </span>
                            )}
                            {quiz.derivedDifficulty && (
                              <span
                                className={`rounded-md px-2 py-0.5 ${difficultyBadgeClass(
                                  quiz.derivedDifficulty
                                )}`}
                              >
                                {quiz.derivedDifficulty}
                              </span>
                            )}
                            <span className="rounded-md bg-[var(--surface-variant)] px-2 py-0.5 font-mono-num text-[var(--muted)] tabular-nums">
                              {quiz.resolvedQuestions.length} question
                              {quiz.resolvedQuestions.length > 1 ? 's' : ''}
                            </span>
                          </div>
                          {lastAtt && (
                            <p className="mt-2 text-[11.5px] font-semibold text-[var(--muted)] tabular-nums">
                              Dernière note : {formatMoroccanGrade(lastAtt.score, lastAtt.total)}
                              {lastDate ? ` · ${lastDate}` : ''}
                            </p>
                          )}
                        </div>
                        <div className="mt-3.5 flex items-center justify-between border-t border-[var(--outline-soft)] pt-2.5 text-xs">
                          <span className="text-[var(--subtle)]">
                            {lastAtt ? 'Déjà réalisée' : 'Pas encore faite'}
                          </span>
                          <span className="font-bold text-[var(--primary)]">Ouvrir →</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </>
      ) : (
        /* Exams Tab (shown only when exams.length > 0) */
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-[var(--gold)]" />
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Examens blancs disponibles
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {exams.map((exam) => {
              const remainingSec =
                typeof exam.scheduledAtMs === 'number' && exam.scheduledAtMs > nowMs
                  ? Math.floor((exam.scheduledAtMs - nowMs) / 1000)
                  : 0;
              return (
                <div
                  key={exam.id}
                  className="mc-card mc-card-hover flex flex-col justify-between rounded-[24px] p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--subtle)]">
                      <span className="break-words">{exam.moduleTitle || 'Examen général'}</span>
                      <span className="shrink-0 font-mono-num tabular-nums">
                        {exam.durationMinutes} min · {exam.questionCount} questions
                      </span>
                    </div>
                    <h4 className="mt-2 font-display text-base font-bold text-[var(--ink)]">
                      {exam.title}
                    </h4>
                    {remainingSec > 0 && (
                      <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[var(--gold-soft)] px-2.5 py-1 font-mono-num text-xs font-semibold text-[var(--gold-ink)] tabular-nums">
                        <Clock className="h-3.5 w-3.5" />
                        <span>Début dans {formatCountdown(remainingSec)}</span>
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPendingExam(exam)}
                    className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--gold)]/60 bg-[var(--gold-soft)] px-4 text-sm font-semibold text-[var(--gold-ink)] transition hover:opacity-92"
                  >
                    <Clock className="h-4 w-4" />
                    <span>Passer l’examen blanc</span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Attempts */}
      {attempts.length > 0 && (
        <section className="space-y-3 pt-1">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-[var(--muted)]" />
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Dernières séries terminées
            </h3>
          </div>

          <div className="mc-card overflow-hidden rounded-[22px] divide-y divide-[var(--outline-soft)]">
            {attempts.slice(0, 6).map((att) => {
              const pct = att.total > 0 ? Math.round((att.score / att.total) * 100) : 0;
              return (
                <div
                  key={att.id}
                  className="flex min-h-[60px] items-center justify-between gap-4 px-4 sm:px-5 py-3"
                >
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-sm font-semibold leading-snug text-[var(--ink)]">
                      {att.title}
                    </p>
                    <p className="text-xs text-[var(--subtle)]">
                      {att.source === 'exam'
                        ? 'Examen blanc'
                        : att.source === 'ai'
                        ? 'Série IA'
                        : 'Entraînement'}
                      {formatDateFr(att.createdAt) ? ` · ${formatDateFr(att.createdAt)}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono-num text-sm font-bold text-[var(--ink)] tabular-nums">
                      Note : {formatMoroccanGrade(att.score, att.total)}
                    </p>
                    <p
                      className={`font-mono-num text-xs font-semibold tabular-nums ${
                        pct >= 85
                          ? 'text-[var(--success)]'
                          : pct >= 60
                          ? 'text-[var(--primary)]'
                          : pct >= 40
                          ? 'text-[var(--warning)]'
                          : 'text-[var(--danger)]'
                      }`}
                    >
                      {pct}% ({att.score}/{att.total})
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={Boolean(pendingExam)}
        title="Commencer l’examen ?"
        description={
          pendingExam ? (
            <p>
              <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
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
