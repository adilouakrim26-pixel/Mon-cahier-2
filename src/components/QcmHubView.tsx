import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  Clock,
  GraduationCap,
  History,
  ListChecks,
  Trophy,
} from 'lucide-react';
import type {
  ActiveQuizSession,
  AttemptRecord,
  CourseModule,
  ExamDef,
  Question,
  QuizDef,
} from '../types';
import { formatCountdown, formatDateFr, formatMoroccanGrade, shuffleArray } from '../lib/sanitize';
import { ModuleArtwork } from './ModuleArtwork';
import { ConfirmDialog } from './ConfirmDialog';

interface QcmHubViewProps {
  modules: CourseModule[];
  questions: Question[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  attempts: AttemptRecord[];
  isAdmin: boolean;
  onOpenBuilder: (opts?: { moduleId?: string; lessonId?: string }) => void;
  onStartSession: (session: ActiveQuizSession) => void;
}

export const QcmHubView: React.FC<QcmHubViewProps> = ({
  modules,
  questions,
  quizzes,
  exams,
  attempts,
  isAdmin,
  onOpenBuilder,
  onStartSession,
}) => {
  const [subTab, setSubTab] = useState<'modules' | 'exams'>('modules');
  const [launcherError, setLauncherError] = useState<string | null>(null);
  const [pendingExam, setPendingExam] = useState<ExamDef | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const effectiveSubTab = exams.length > 0 ? subTab : 'modules';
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

  const moduleStats = useMemo(() => {
    const qCounts = new Map<string, number>();
    const quizCounts = new Map<string, number>();
    for (const q of questions) {
      if (q.moduleId) qCounts.set(q.moduleId, (qCounts.get(q.moduleId) || 0) + 1);
    }
    for (const quiz of quizzes) {
      if (quiz.moduleId) quizCounts.set(quiz.moduleId, (quizCounts.get(quiz.moduleId) || 0) + 1);
    }
    return { qCounts, quizCounts };
  }, [questions, quizzes]);

  const handleLaunchSavedQuiz = (quiz: QuizDef) => {
    setLauncherError(null);
    const map = new Map(questions.map((q) => [q.id, q]));
    let selected = quiz.questionIds.map((id) => map.get(id)).filter((q): q is Question => Boolean(q));
    if (selected.length === 0 && quiz.moduleId) {
      selected = questions
        .filter((q) => q.moduleId === quiz.moduleId && (!quiz.lessonId || q.lessonId === quiz.lessonId))
        .slice(0, quiz.questionCount || 20);
    }
    if (selected.length === 0) {
      setLauncherError('Les questions de ce quiz ne sont pas encore disponibles hors ligne.');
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
    const map = new Map(questions.map((q) => [q.id, q]));
    let selected = exam.questionIds.map((id) => map.get(id)).filter((q): q is Question => Boolean(q));
    if (selected.length === 0 && exam.moduleId) {
      selected = shuffleArray(questions.filter((q) => q.moduleId === exam.moduleId)).slice(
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

      {/* Compact Summary Strip */}
      <section className="hero-emerald rounded-[20px] px-4 py-3 sm:px-5 sm:py-3.5 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="font-editorial text-lg font-bold text-[#FFFEFA] sm:text-xl">
              {effectiveSubTab === 'modules' ? 'Entraînement & Séries' : 'Examens blancs'}
            </h2>
            <p className="text-xs text-[#E1EFE7]/85">
              {effectiveSubTab === 'modules'
                ? 'Créez un entraînement sur mesure ou lancez une série prête.'
                : 'Simulez les conditions réelles avec chronomètre et note sur /20.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[#E4F1EC] tabular-nums shrink-0">
            <span>
              <strong className="font-mono-num text-sm font-bold text-[#F2D79A]">
                {quizzes.length}
              </strong>{' '}
              {quizzes.length > 1 ? 'séries prêtes' : 'série prête'}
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
                {questions.length}
              </strong>{' '}
              questions
            </span>
          </div>
        </div>
      </section>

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
          {/* 1. Entraînement personnalisé (single unified builder + direct module prefill) */}
          <section className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--ink)]">
                  Entraînement personnalisé
                </h3>
                <p className="text-xs text-[var(--subtle)]">
                  Choisissez le module, la leçon, le nombre et le type de questions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenBuilder()}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-2xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] shadow-sm transition active:scale-[0.985] hover:opacity-93 whitespace-nowrap sm:text-sm"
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
                  const quizCount = moduleStats.quizCounts.get(mod.id) || 0;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => onOpenBuilder({ moduleId: mod.id })}
                      className="mc-card mc-card-hover flex min-h-[82px] w-full items-center gap-3.5 rounded-[22px] p-4 text-start"
                    >
                      <ModuleArtwork artworkKey={mod.artworkKey} code={mod.code} size="sm" />
                      <div className="min-w-0 flex-1">
                        <h4 className="font-display text-[15px] font-bold leading-snug text-[var(--ink)]">
                          {mod.title}
                        </h4>
                        <p className="mt-1 text-xs text-[var(--subtle)] tabular-nums">
                          {qCount} question{qCount > 1 ? 's' : ''}
                          {quizCount > 0
                            ? ` · ${quizCount} série${quizCount > 1 ? 's' : ''} prête${quizCount > 1 ? 's' : ''}`
                            : ''}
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

          {/* 2. Séries prêtes */}
          {quizzes.length > 0 && (
            <section className="space-y-3 pt-1">
              <div className="flex items-start gap-2">
                <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--ink)]">
                    Séries prêtes
                  </h3>
                  <p className="text-xs text-[var(--subtle)]">
                    Des séries déjà préparées, prêtes à commencer.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {quizzes.map((quiz) => (
                  <button
                    key={quiz.id}
                    type="button"
                    onClick={() => handleLaunchSavedQuiz(quiz)}
                    className="mc-card mc-card-hover flex h-full flex-col justify-between rounded-[22px] p-4 text-start"
                  >
                    <div>
                      <p className="text-xs text-[var(--subtle)]">
                        {quiz.moduleTitle || 'Module'}
                        {quiz.difficulty ? ` · ${quiz.difficulty}` : ''}
                      </p>
                      <h4 className="mt-1 font-display text-[15px] font-bold leading-snug text-[var(--ink)]">
                        {quiz.title}
                      </h4>
                    </div>
                    <div className="mt-3.5 flex items-center justify-between border-t border-[var(--outline-soft)] pt-2.5 text-xs">
                      <span className="font-mono-num text-[var(--muted)] tabular-nums">
                        {quiz.questionCount} questions
                      </span>
                      <span className="font-semibold text-[var(--primary)]">Commencer →</span>
                    </div>
                  </button>
                ))}
              </div>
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

          {exams.length === 0 ? (
            <div className="mc-card rounded-3xl p-8 text-center">
              <GraduationCap className="mx-auto h-10 w-10 text-[var(--outline)]" />
              <p className="mt-3 font-display text-base font-semibold text-[var(--ink)]">
                Aucun examen blanc programmé
              </p>
              <p className="mt-1 text-sm text-[var(--subtle)]">
                En attendant, entraînez-vous librement avec une série ciblée par module.
              </p>
              <button
                type="button"
                onClick={() => onOpenBuilder()}
                className="mt-5 inline-flex min-h-[48px] items-center justify-center rounded-2xl bg-[var(--primary)] px-6 text-sm font-semibold text-[var(--on-primary)] transition hover:opacity-92"
              >
                Lancer une série libre
              </button>
            </div>
          ) : (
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
                        <span>{exam.moduleTitle || 'Examen général'}</span>
                        <span className="font-mono-num tabular-nums">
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
          )}
        </section>
      )}

      {/* Recent Attempts */}
      {attempts.length > 0 && (
        <section className="space-y-3 pt-1">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-[var(--muted)]" />
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Dernières tentatives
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
                    <p className="truncate text-sm font-semibold text-[var(--ink)]">{att.title}</p>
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
