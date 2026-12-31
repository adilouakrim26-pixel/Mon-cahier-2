import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Clock, History, Trophy } from 'lucide-react';
import type {
  ActiveQuizSession,
  AttemptRecord,
  ExamDef,
  Question,
  QuizDef,
} from '../types';
import { formatCountdown, formatDateFr, formatMoroccanGrade, shuffleArray } from '../lib/sanitize';

interface QcmHubViewProps {
  questions: Question[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  attempts: AttemptRecord[];
  isAdmin: boolean;
  onOpenBuilder: (opts?: { moduleId?: string; lessonId?: string }) => void;
  onStartSession: (session: ActiveQuizSession) => void;
}

export const QcmHubView: React.FC<QcmHubViewProps> = ({
  questions,
  quizzes,
  exams,
  attempts,
  isAdmin,
  onOpenBuilder,
  onStartSession,
}) => {
  const [launcherError, setLauncherError] = useState<string | null>(null);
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
    <div className="space-y-6 mc-animate-in">
      {/* Emerald Hero Banner */}
      <section className="hero-emerald rounded-[28px] p-6 sm:p-8 shadow-md">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold tracking-wide text-[#D4AF6A]">
              Préparation aux évaluations
            </p>
            <h1 className="mt-1.5 font-display text-3xl sm:text-[34px] font-bold tracking-tight text-[#FFFEFA]">
              Entraînement & Examens
            </h1>
            <p className="mt-2 max-w-xl text-sm sm:text-[15px] leading-relaxed text-[#E1EFE7]/90">
              Composez une série QCU/QCM sur mesure ou lancez un examen blanc chronométré avec
              correction détaillée.
            </p>
          </div>

          <div className="flex items-center gap-7 border-t border-white/15 pt-4 sm:border-t-0 sm:pt-0 shrink-0">
            <div>
              <p className="font-mono-num text-2xl sm:text-3xl font-bold text-[#F2D79A] tabular-nums">
                {exams.length}
              </p>
              <p className="text-xs text-[#E1EFE7]/80">Examens</p>
            </div>
            <div>
              <p className="font-mono-num text-2xl sm:text-3xl font-bold text-[#FFFEFA] tabular-nums">
                {quizzes.length}
              </p>
              <p className="text-xs text-[#E1EFE7]/80">Quiz partagés</p>
            </div>
            {isAdmin && (
              <div>
                <p className="font-mono-num text-2xl sm:text-3xl font-bold text-[#52E588] tabular-nums">
                  {questions.length}
                </p>
                <p className="text-xs text-[#E1EFE7]/80">Banque (Admin)</p>
              </div>
            )}
          </div>
        </div>

        {/* Clean Primary Trigger opening the Liquid Glass Quiz Builder Sheet */}
        <div className="mt-6">
          <button
            type="button"
            onClick={() => onOpenBuilder()}
            className="inline-flex min-h-[52px] w-full items-center justify-center rounded-2xl bg-[#D4AF6A] px-7 text-[15px] font-bold text-[#302208] shadow-md transition hover:opacity-93 active:scale-[0.99] sm:w-auto"
          >
            Créer un entraînement
          </button>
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

      {/* Mock Exams */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-5 w-5 text-[var(--gold)]" />
          <h2 className="font-display text-lg font-bold text-[var(--ink)]">Examens blancs</h2>
        </div>

        {exams.length === 0 ? (
          <div className="mc-card rounded-3xl p-7 text-center text-sm text-[var(--subtle)]">
            Aucun examen blanc n’est encore programmé.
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
                    <h3 className="mt-2 font-display text-base sm:text-[17px] font-bold text-[var(--ink)]">
                      {exam.title}
                    </h3>
                    {remainingSec > 0 && (
                      <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[var(--gold-soft)] px-2.5 py-1 font-mono-num text-xs font-semibold text-[var(--gold-ink)] tabular-nums">
                        <Clock className="h-3.5 w-3.5" />
                        <span>Début dans {formatCountdown(remainingSec)}</span>
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleLaunchExam(exam)}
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

      {/* Shared Quizzes */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-[var(--primary)]" />
          <h2 className="font-display text-lg font-bold text-[var(--ink)]">Quiz partagés</h2>
        </div>

        {quizzes.length === 0 ? (
          <div className="mc-card rounded-3xl p-7 text-center text-sm text-[var(--subtle)]">
            Aucun quiz partagé n’est encore publié.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {quizzes.map((quiz) => (
              <button
                key={quiz.id}
                type="button"
                onClick={() => handleLaunchSavedQuiz(quiz)}
                className="mc-card mc-card-hover flex h-full flex-col justify-between rounded-[24px] p-5 text-left"
              >
                <div>
                  <p className="text-xs text-[var(--subtle)]">
                    {quiz.moduleTitle || 'Module'}
                    {quiz.difficulty ? ` · ${quiz.difficulty}` : ''}
                  </p>
                  <h3 className="mt-1.5 font-display text-base font-bold leading-snug text-[var(--ink)]">
                    {quiz.title}
                  </h3>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-[var(--outline-soft)] pt-3 text-xs">
                  <span className="font-mono-num text-[var(--muted)] tabular-nums">
                    {quiz.questionCount} questions
                  </span>
                  <span className="font-semibold text-[var(--primary)]">Ouvrir →</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Recent Attempts */}
      {attempts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-[var(--muted)]" />
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              Dernières tentatives
            </h2>
          </div>

          <div className="mc-card overflow-hidden rounded-[24px] divide-y divide-[var(--outline-soft)]">
            {attempts.slice(0, 6).map((att) => {
              const pct = att.total > 0 ? Math.round((att.score / att.total) * 100) : 0;
              return (
                <div
                  key={att.id}
                  className="flex min-h-[60px] items-center justify-between gap-4 px-5 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--ink)]">{att.title}</p>
                    <p className="text-xs text-[var(--subtle)]">
                      {att.source === 'exam'
                        ? 'Examen blanc'
                        : att.source === 'ai'
                        ? 'Série IA'
                        : 'Banque QCM'}
                      {formatDateFr(att.createdAt) ? ` · ${formatDateFr(att.createdAt)}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono-num text-sm font-bold text-[var(--ink)] tabular-nums">
                      {formatMoroccanGrade(att.score, att.total)}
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
    </div>
  );
};
