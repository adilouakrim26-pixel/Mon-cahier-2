import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  Clock,
  Flag,
  HelpCircle,
  MinusCircle,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import type { ActiveQuizSession, Question } from '../types';
import { parseExplanation } from '../lib/explanations';
import {
  REPORT_REASON_LABELS,
  submitQuestionReport,
  type ReportReason,
} from '../lib/contentAudit';
import { formatCountdown, formatMoroccanGrade, indexToLetter } from '../lib/sanitize';
import { ConfirmDialog } from './ConfirmDialog';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';
import { VerifyCheckIcon } from './MicroMotions';
import {
  clearQuizDraftAnswers,
  readQuizDraftAnswers,
  writeQuizDraftAnswers,
} from '../lib/localCache';
import {
  computeQuizOutcomes,
  evaluateQuestion,
  type QuestionOutcome,
} from '../lib/quizScoring';

interface QuizPlayerProps {
  session: ActiveQuizSession;
  showArabicTips?: boolean;
  initialAnswers?: Record<string, number[]>;
  initialIdkIds?: string[];
  initialSubmitted?: boolean;
  initialQuestionId?: string;
  bookmarkedQuestionIds?: Set<string>;
  onToggleQuestionBookmark?: (q: Question) => void;
  onDraftChange?: (draft: { answers: Record<string, number[]>; idkIds: string[] }) => void;
  onMistakesUpdated?: (outcomes: Record<string, QuestionOutcome>) => void;
  onRetryMistakesOnly?: (wrongQs: Question[]) => void;
  onNewSeriesSameLesson?: (lessonId?: string, moduleId?: string) => void;
  onExit: () => void;
  onBackToModules?: () => void;
  onReadCourse?: (
    lessonId?: string,
    moduleId?: string,
    ctx?: {
      questionId?: string;
      answers: Record<string, number[]>;
      idkIds: string[];
      submitted: boolean;
    }
  ) => void;
  onFlushDraft?: (draft: {
    answeredCount: number;
    total: number;
    answersMap: Record<string, number[]>;
  }) => void;
  onSaveAttempt: (result: {
    score: number;
    total: number;
    answeredCount: number;
    answersMap: Record<string, number[]>;
  }) => Promise<void>;
  reporterUid?: string;
  reporterEmail?: string;
}

export const QuizPlayer: React.FC<QuizPlayerProps> = ({
  session,
  showArabicTips = true,
  initialAnswers,
  initialIdkIds,
  initialSubmitted = false,
  initialQuestionId,
  bookmarkedQuestionIds,
  onToggleQuestionBookmark,
  onDraftChange,
  onMistakesUpdated,
  onRetryMistakesOnly,
  onNewSeriesSameLesson,
  onExit,
  onBackToModules,
  onReadCourse,
  onFlushDraft,
  onSaveAttempt,
  reporterUid,
  reporterEmail,
}) => {
  const [answers, setAnswers] = useState<Record<string, number[]>>(() => {
    const validIds = new Set(session.questions.map((q) => q.id));
    const source = initialAnswers || readQuizDraftAnswers(session.id);
    if (!source) return {};
    const filtered: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(source)) {
      if (validIds.has(k) && Array.isArray(v)) filtered[k] = v;
    }
    return filtered;
  });
  const [idkIds, setIdkIds] = useState<Set<string>>(() => {
    const validIds = new Set(session.questions.map((q) => q.id));
    const seed = initialIdkIds || session.initialIdkIds || [];
    return new Set(seed.filter((id) => validIds.has(id)));
  });
  const [submitted, setSubmitted] = useState(initialSubmitted);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [activeCardIdx, setActiveCardIdx] = useState(0);
  const [reportingQId, setReportingQId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<ReportReason>('wrong_answer');
  const [reportNote, setReportNote] = useState('');
  const [reportSending, setReportSending] = useState(false);
  const [reportedQIds, setReportedQIds] = useState<Set<string>>(() => new Set());
  const [reportFeedback, setReportFeedback] = useState<Record<string, string>>({});

  const handleSubmitReport = async (q: Question) => {
    if (!reporterUid || reportSending) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setReportFeedback((prev) => ({
        ...prev,
        [q.id]: 'Connexion Internet requise pour envoyer le signalement.',
      }));
      return;
    }
    setReportSending(true);
    try {
      await submitQuestionReport({
        questionId: q.id,
        questionPrompt: q.prompt,
        moduleId: q.moduleId,
        lessonId: q.lessonId,
        reason: reportReason,
        note: reportNote,
        reporterUid,
        reporterEmail,
      });
      setReportedQIds((prev) => new Set(prev).add(q.id));
      setReportingQId(null);
      setReportNote('');
      setReportFeedback((prev) => ({
        ...prev,
        [q.id]: 'Signalement envoyé. Merci.',
      }));
    } catch {
      setReportFeedback((prev) => ({
        ...prev,
        [q.id]: 'Impossible d’envoyer le signalement pour le moment.',
      }));
    } finally {
      setReportSending(false);
    }
  };
  const [highlightedQId, setHighlightedQId] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<'exit' | 'submit' | 'restart' | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    session.isMockExam && session.durationMinutes ? session.durationMinutes * 60 : 0
  );
  const keyboardOpen = useKeyboardOpen();

  // Save draft progress immediately on every answer/IDK tap (0 Firestore writes mid-quiz!)
  useEffect(() => {
    if (submitted) return;
    const t = window.setTimeout(() => {
      if (Object.keys(answers).length > 0 || idkIds.size > 0) {
        writeQuizDraftAnswers(session.id, answers);
        onDraftChange?.({ answers, idkIds: Array.from(idkIds) });
      }
    }, 120);
    return () => window.clearTimeout(t);
  }, [answers, idkIds, session.id, submitted, onDraftChange]);

  const cardRefs = useRef<(HTMLElement | null)[]>([]);
  const summaryRef = useRef<HTMLElement | null>(null);
  const submittedRef = useRef(initialSubmitted);

  // Scroll back smoothly to exact question if returning from "Lire le cours"
  useEffect(() => {
    if (!initialQuestionId) return;
    const idx = session.questions.findIndex((q) => q.id === initialQuestionId);
    if (idx < 0) return;
    const t = window.setTimeout(() => {
      cardRefs.current[idx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedQId(initialQuestionId);
      window.setTimeout(() => {
        setHighlightedQId((prev) => (prev === initialQuestionId ? null : prev));
      }, 2200);
    }, 80);
    return () => window.clearTimeout(t);
  }, [initialQuestionId, session.id, session.questions]);

  const total = session.questions.length;

  const answeredCount = useMemo(
    () =>
      session.questions.filter((q) => (answers[q.id]?.length || 0) > 0 || idkIds.has(q.id)).length,
    [session.questions, answers, idkIds]
  );

  const progressPct = total > 0 ? Math.round((answeredCount / total) * 100) : 0;

  const outcomes = useMemo(
    () => computeQuizOutcomes(session.questions, answers, idkIds),
    [session.questions, answers, idkIds]
  );

  const mistakeQuestions = useMemo(
    () =>
      session.questions.filter((q) => {
        const o = outcomes.map[q.id];
        return o === 'wrong' || o === 'idk';
      }),
    [session.questions, outcomes.map]
  );

  const percentScore = outcomes.percentScore;
  const grade20 = outcomes.grade20;

  const tier = useMemo(() => {
    if (percentScore >= 85) {
      return {
        label: 'Excellence',
        stamp: 'ممتاز',
        verdict: 'إتقان ممتاز لهاد السلسلة.',
        accentVar: 'var(--success)',
        softVar: 'var(--success-soft)',
      };
    }
    if (percentScore >= 60) {
      return {
        label: 'Objectif atteint',
        stamp: 'تقدم واضح',
        verdict: 'قاعدة مزيانة، راجع غير التفاصيل اللي فاتتك.',
        accentVar: 'var(--exercices)',
        softVar: 'var(--exercices-soft)',
      };
    }
    if (percentScore >= 40) {
      return {
        label: 'En progression',
        stamp: 'قريب',
        verdict: 'قريب، الأخطاء قليلة. راجع الشرح لتحت.',
        accentVar: 'var(--warning)',
        softVar: 'var(--warning-soft)',
      };
    }
    return {
      label: 'À retravailler',
      stamp: 'خاصها إعادة',
      verdict: 'هاد الدرس خاصو إعادة وقراءة سريعة.',
      accentVar: 'var(--mistake)',
      softVar: 'var(--mistake-soft)',
    };
  }, [percentScore]);

  const toggleOption = useCallback(
    (question: Question, optIndex: number) => {
      if (submitted) return;
      setIdkIds((prev) => {
        if (!prev.has(question.id)) return prev;
        const next = new Set(prev);
        next.delete(question.id);
        return next;
      });
      setAnswers((prev) => {
        const current = prev[question.id] || [];
        if (question.questionType === 'QCU') {
          return { ...prev, [question.id]: [optIndex] };
        }
        const exists = current.includes(optIndex);
        const next = exists ? current.filter((i) => i !== optIndex) : [...current, optIndex].sort((a, b) => a - b);
        return { ...prev, [question.id]: next };
      });
    },
    [submitted]
  );

  const toggleIdk = useCallback(
    (question: Question) => {
      if (submitted) return;
      setIdkIds((prev) => {
        const next = new Set(prev);
        if (next.has(question.id)) {
          next.delete(question.id);
        } else {
          next.add(question.id);
          setAnswers((aPrev) => {
            if (!aPrev[question.id]) return aPrev;
            const copy = { ...aPrev };
            delete copy[question.id];
            return copy;
          });
        }
        return next;
      });
    },
    [submitted]
  );

  const handleSubmit = useCallback(async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitted(true);
    setJustSubmitted(true);
    window.setTimeout(() => setJustSubmitted(false), 1400);
    setSaving(true);
    setSaveNotice(null);

    const summary = computeQuizOutcomes(session.questions, answers, idkIds);

    clearQuizDraftAnswers(session.id);
    onMistakesUpdated?.(summary.map);

    window.setTimeout(() => {
      summaryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);

    try {
      await onSaveAttempt({
        score: summary.exact,
        total: summary.total,
        answeredCount: summary.answeredCount,
        answersMap: answers,
      });
      setSaveNotice('Résultat enregistré sur votre profil.');
    } catch {
      setSaveNotice('Résultat conservé localement (synchronisation en attente).');
    } finally {
      setSaving(false);
    }
  }, [answers, idkIds, onMistakesUpdated, onSaveAttempt, session.id, session.questions]);

  // Live mock exam countdown
  useEffect(() => {
    if (!session.isMockExam || submitted || !session.durationMinutes) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          void handleSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [session.isMockExam, session.durationMinutes, submitted, handleSubmit]);

  // Track visible question card for PC keyboard shortcuts
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const idx = Number((entry.target as HTMLElement).dataset.qindex);
            if (!Number.isNaN(idx)) {
              bestRatio = entry.intersectionRatio;
              bestIdx = idx;
            }
          }
        }
        if (bestIdx >= 0) setActiveCardIdx(bestIdx);
      },
      { threshold: [0.25, 0.5, 0.75] }
    );
    cardRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [session.questions.length]);

  const requestExit = useCallback(() => {
    if (!submitted && answeredCount > 0) {
      setConfirmKind('exit');
      return;
    }
    onExit();
  }, [submitted, answeredCount, onExit]);

  const requestSubmit = useCallback(() => {
    if (!submitted && answeredCount < total) {
      setConfirmKind('submit');
      return;
    }
    void handleSubmit();
  }, [submitted, answeredCount, total, handleSubmit]);

  const requestRestart = useCallback(() => {
    if (answeredCount > 0) {
      setConfirmKind('restart');
      return;
    }
    submittedRef.current = false;
    setAnswers({});
    setSubmitted(false);
    setSaveNotice(null);
    setSecondsLeft(session.isMockExam && session.durationMinutes ? session.durationMinutes * 60 : 0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [answeredCount, session.isMockExam, session.durationMinutes]);

  // PC Keyboard Shortcuts: 1-8 selects option on visible card, Esc requests exit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmKind) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        requestExit();
        return;
      }
      if (!submitted && /^[1-8]$/.test(e.key)) {
        const optionIdx = Number(e.key) - 1;
        const activeQ = session.questions[activeCardIdx];
        if (activeQ && optionIdx < activeQ.options.length) {
          e.preventDefault();
          toggleOption(activeQ, optionIdx);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCardIdx, confirmKind, requestExit, session.questions, submitted, toggleOption]);

  const scrollToFirstError = () => {
    const idx = session.questions.findIndex((q) => outcomes.map[q.id] !== 'exact');
    if (idx >= 0 && cardRefs.current[idx]) {
      cardRefs.current[idx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const jumpToFirstUnanswered = () => {
    const idx = session.questions.findIndex(
      (q) => (answers[q.id]?.length || 0) === 0 && !idkIds.has(q.id)
    );
    if (idx >= 0) {
      const targetQ = session.questions[idx];
      setHighlightedQId(targetQ.id);
      window.setTimeout(() => {
        cardRefs.current[idx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
      window.setTimeout(() => {
        setHighlightedQId((prev) => (prev === targetQ.id ? null : prev));
      }, 2800);
    }
  };

  const canOpenCourse = Boolean(onReadCourse && (session.lessonId || session.moduleId));

  const handleRestart = () => {
    submittedRef.current = false;
    clearQuizDraftAnswers(session.id);
    setAnswers({});
    setIdkIds(new Set());
    setSubmitted(false);
    setSaveNotice(null);
    setSecondsLeft(session.isMockExam && session.durationMinutes ? session.durationMinutes * 60 : 0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div data-section="exercices" className="min-h-dvh bg-[var(--bg)] text-[var(--ink)]">
      {/* Calm Paper Sticky Header with safe-area top padding */}
      <header
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className="sticky top-0 z-40 border-b border-[var(--outline)] bg-[var(--surface-warm)]/95 text-[var(--ink)] backdrop-blur-md"
      >
        <div className="mx-auto flex max-w-[820px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={requestExit}
              aria-label="Quitter le quiz (Échap)"
              title="Retour"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] transition hover:bg-[var(--surface-variant)] active:scale-95"
            >
              <ArrowLeft className="h-4.5 w-4.5" strokeWidth={1.8} />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm sm:text-[15px] font-semibold text-[var(--ink)]">
                {session.title}
              </h1>
              <p className="text-xs text-[var(--muted)] tabular-nums">
                {answeredCount} / {total} répondue{answeredCount > 1 ? 's' : ''}
                {session.subtitle ? ` · ${session.subtitle}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {session.isMockExam && !submitted && (
              <div
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border px-2.5 font-mono-num text-xs font-bold tabular-nums ${
                  secondsLeft <= 120
                    ? 'border-[var(--mistake)] bg-[var(--mistake-soft)] text-[var(--mistake)]'
                    : 'border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)]'
                }`}
              >
                <Clock className="h-3.5 w-3.5" strokeWidth={1.8} />
                <span>{formatCountdown(secondsLeft)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Thin Fixed Exercices Progress Bar */}
        <div className="h-[3px] w-full bg-[var(--surface-variant)]">
          <div
            className="h-full bg-[var(--exercices)] transition-all duration-300"
            style={{ width: `${submitted ? 100 : progressPct}%` }}
          />
        </div>
      </header>

      {/* Main Quiz Stack */}
      <main className={`mx-auto max-w-[780px] space-y-5 px-4 py-6 sm:px-6 ${!submitted ? 'pb-32' : 'pb-16'}`}>
        {/* Quiet Corrected Notebook Paper Result Summary (ONE subtle stamp, NO confetti/heavy gradient) */}
        {submitted && (
          <section
            ref={summaryRef}
            className="mc-card-hero mc-animate-in relative overflow-hidden p-6 sm:p-8 text-center"
          >
            <p className="text-xs font-medium tracking-wide text-[var(--subtle)]">
              Bilan de la session
            </p>

            {/* Centered Score + Single Tilted Semantic Stamp */}
            <div className="mt-4 flex flex-col items-center justify-center gap-3">
              <div className="flex flex-wrap items-center justify-center gap-3">
                <p className="font-mono-num text-[38px] sm:text-[46px] font-bold leading-none text-[var(--ink)] tabular-nums">
                  {grade20}
                </p>
                <span
                  dir="rtl"
                  className="mc-stamp inline-flex items-center px-3 py-1 font-hand text-[17px] font-bold select-none"
                  style={{
                    color: tier.accentVar,
                    borderColor: tier.accentVar,
                    backgroundColor: tier.softVar,
                  }}
                >
                  {tier.stamp}
                </span>
              </div>

              <p className="text-sm font-medium text-[var(--muted)] tabular-nums">
                {outcomes.exact} bonne{outcomes.exact > 1 ? 's' : ''} réponse{outcomes.exact > 1 ? 's' : ''} sur{' '}
                {total} · {percentScore}%
              </p>

              <p dir="rtl" className="font-arabic text-[15px] font-medium text-[var(--ink)]">
                {tier.verdict}
              </p>
            </div>

            {/* Quiet Proportional Bar */}
            <div className="mx-auto mt-5 flex h-2 max-w-[420px] overflow-hidden rounded-full bg-[var(--surface-variant)]">
              {outcomes.exact > 0 && (
                <div
                  className="h-full bg-[var(--success)] transition-all duration-500"
                  style={{ width: `${(outcomes.exact / Math.max(1, total)) * 100}%` }}
                  title={`Exactes: ${outcomes.exact}`}
                />
              )}
              {outcomes.wrong > 0 && (
                <div
                  className="h-full bg-[var(--mistake)] transition-all duration-500"
                  style={{ width: `${(outcomes.wrong / Math.max(1, total)) * 100}%` }}
                  title={`Erreurs: ${outcomes.wrong}`}
                />
              )}
              {outcomes.idk > 0 && (
                <div
                  className="h-full bg-[var(--profil)] transition-all duration-500"
                  style={{ width: `${(outcomes.idk / Math.max(1, total)) * 100}%` }}
                  title={`Je ne sais pas: ${outcomes.idk}`}
                />
              )}
              {outcomes.skipped > 0 && (
                <div
                  className="h-full bg-[var(--warning)] transition-all duration-500"
                  style={{ width: `${(outcomes.skipped / Math.max(1, total)) * 100}%` }}
                  title={`Sans réponse: ${outcomes.skipped}`}
                />
              )}
            </div>

            {/* Quiet Breakdown Row */}
            <div className="mx-auto mt-4 flex max-w-[520px] flex-wrap items-center justify-center gap-x-5 gap-y-2 border-y border-[var(--outline)] py-3 text-xs tabular-nums">
              <span className="font-medium text-[var(--muted)]">
                Correct :{' '}
                <strong className="font-mono-num text-sm font-bold text-[var(--success)]">
                  {outcomes.exact}
                </strong>
              </span>
              <span className="font-medium text-[var(--muted)]">
                Faux :{' '}
                <strong className="font-mono-num text-sm font-bold text-[var(--mistake)]">
                  {outcomes.wrong}
                </strong>
              </span>
              <span className="font-medium text-[var(--muted)]">
                Je ne sais pas :{' '}
                <strong className="font-mono-num text-sm font-bold text-[var(--profil)]">
                  {outcomes.idk}
                </strong>
              </span>
              {outcomes.skipped > 0 && (
                <span className="font-medium text-[var(--muted)]">
                  Sans réponse :{' '}
                  <strong className="font-mono-num text-sm font-bold text-[var(--warning)]">
                    {outcomes.skipped}
                  </strong>
                </span>
              )}
            </div>

            {/* Clear Next Steps — ONE primary button */}
            <div className="mt-5 flex flex-col items-center gap-2.5">
              {onRetryMistakesOnly && mistakeQuestions.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onRetryMistakesOnly(mistakeQuestions)}
                  className="mc-btn-primary w-full max-w-[360px]"
                >
                  <RotateCcw className="h-4 w-4" strokeWidth={1.8} />
                  <span>Revoir les erreurs ({mistakeQuestions.length})</span>
                </button>
              ) : onNewSeriesSameLesson && (session.lessonId || session.moduleId) ? (
                <button
                  type="button"
                  onClick={() => onNewSeriesSameLesson(session.lessonId, session.moduleId)}
                  className="mc-btn-primary w-full max-w-[360px]"
                >
                  <span>Nouvelle série</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onBackToModules || onExit}
                  className="mc-btn-primary w-full max-w-[360px]"
                >
                  <span>Retour aux modules</span>
                </button>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                {onRetryMistakesOnly && mistakeQuestions.length > 0 && onNewSeriesSameLesson && (session.lessonId || session.moduleId) && (
                  <button
                    type="button"
                    onClick={() => onNewSeriesSameLesson(session.lessonId, session.moduleId)}
                    className="mc-btn-secondary"
                  >
                    <span>Nouvelle série</span>
                  </button>
                )}
                {canOpenCourse && (
                  <button
                    type="button"
                    onClick={() =>
                      onReadCourse?.(session.lessonId, session.moduleId, {
                        answers,
                        idkIds: Array.from(idkIds),
                        submitted,
                      })
                    }
                    className="mc-btn-secondary"
                  >
                    <BookOpen className="h-4 w-4" strokeWidth={1.8} />
                    <span>Retour au cours</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onBackToModules || onExit}
                  className="mc-btn-secondary"
                >
                  <ArrowLeft className="h-4 w-4" strokeWidth={1.8} />
                  <span>Retour aux modules</span>
                </button>
                {(outcomes.wrong > 0 || outcomes.idk > 0 || outcomes.skipped > 0) && (
                  <button
                    type="button"
                    onClick={scrollToFirstError}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-[10px] px-3 text-xs font-semibold text-[var(--exercices)] hover:bg-[var(--exercices-soft)]"
                  >
                    <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.8} />
                    <span>Voir la 1re erreur</span>
                  </button>
                )}
              </div>
            </div>

            {saveNotice && (
              <p role="status" aria-live="polite" className="mt-4 text-xs text-[var(--subtle)]">
                {saving ? 'Enregistrement en cours…' : saveNotice}
              </p>
            )}
          </section>
        )}

        {/* Hint for Desktop Keyboard Shortcuts */}
        {!submitted && (
          <p className="hidden text-center text-xs text-[var(--subtle)] lg:block">
            Raccourcis clavier : touches 1–{Math.min(8, Math.max(4, ...session.questions.map((q) => q.options.length)))} pour choisir sur la question visible · Échap pour quitter
          </p>
        )}

        {/* Question Cards */}
        {session.questions.map((q, qIdx) => {
          const selected = answers[q.id] || [];
          const outcome = outcomes.map[q.id];
          const isQcm = q.questionType === 'QCM';
          const parsedExp = submitted ? parseExplanation(q.explanation) : null;

          const isIdk = idkIds.has(q.id);
          const isSaved = Boolean(bookmarkedQuestionIds?.has(q.id));

          // Subtle side vertical accent bar ONLY after submit (never painting whole card red/green)
          const sideStripeStyle = submitted
            ? outcome === 'exact'
              ? { borderInlineStart: '3.5px solid var(--success)' }
              : outcome === 'wrong'
              ? { borderInlineStart: '3.5px solid var(--mistake)' }
              : outcome === 'idk'
              ? { borderInlineStart: '3.5px solid var(--profil)' }
              : { borderInlineStart: '3.5px solid var(--warning)' }
            : undefined;

          const correctLetters = q.correctIndices
            .slice()
            .sort((a, b) => a - b)
            .map((i) => indexToLetter(i))
            .join(', ');
          const chosenLetters = selected
            .slice()
            .sort((a, b) => a - b)
            .map((i) => indexToLetter(i))
            .join(', ');

          const diffColorClass =
            q.difficulty === 'Facile'
              ? 'text-[var(--success)]'
              : q.difficulty === 'Difficile'
              ? 'text-[var(--mistake)]'
              : 'text-[var(--warning)]';

          return (
            <article
              key={q.id}
              data-qindex={qIdx}
              data-question-id={q.id}
              ref={(el) => {
                cardRefs.current[qIdx] = el;
              }}
              style={sideStripeStyle}
              className={`mc-card overflow-hidden transition-shadow duration-300 ${
                highlightedQId === q.id
                  ? 'ring-2 ring-[var(--warning)]/60'
                  : ''
              }`}
            >
              <div className="p-5 sm:p-6">
                {/* Quiet Unboxed Question Header */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums">
                    <span className="font-mono-num font-bold text-[var(--ink)]">
                      Question {qIdx + 1} / {total}
                    </span>
                    <span className="text-[var(--outline)]" aria-hidden="true">·</span>
                    <span className="font-medium text-[var(--exercices)]">
                      {isQcm ? 'QCM (plusieurs choix)' : 'QCU (1 choix)'}
                    </span>
                    <span className="text-[var(--outline)]" aria-hidden="true">·</span>
                    <span className={`font-medium ${diffColorClass}`}>
                      {q.difficulty}
                    </span>
                  </div>

                  {/* Live Selection or Final Outcome Label + Bookmark */}
                  <div className="flex items-center gap-2">
                    {!submitted ? (
                      isIdk ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--profil)]">
                          <HelpCircle className="h-3.5 w-3.5" strokeWidth={1.8} />
                          Je ne sais pas
                        </span>
                      ) : selected.length > 0 ? (
                        <span className="text-xs font-semibold text-[var(--exercices)] tabular-nums">
                          {isQcm
                            ? `${selected.length} choisie${selected.length > 1 ? 's' : ''}`
                            : 'Choisie'}
                        </span>
                      ) : null
                    ) : outcome === 'exact' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--success)]">
                        <VerifyCheckIcon
                          size={14}
                          done
                          animate={justSubmitted}
                          withTicks={false}
                        />
                        Exact
                      </span>
                    ) : outcome === 'wrong' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--mistake)]">
                        <XCircle className="h-3.5 w-3.5" strokeWidth={1.8} />
                        Erreur
                      </span>
                    ) : outcome === 'idk' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--profil)]">
                        <HelpCircle className="h-3.5 w-3.5" strokeWidth={1.8} />
                        Je ne sais pas
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--warning)]">
                        <MinusCircle className="h-3.5 w-3.5" strokeWidth={1.8} />
                        Sans réponse
                      </span>
                    )}

                    {onToggleQuestionBookmark && (
                      <button
                        type="button"
                        onClick={() => onToggleQuestionBookmark(q)}
                        aria-label={isSaved ? 'Retirer des favoris' : 'Enregistrer la question'}
                        title={isSaved ? 'Question enregistrée' : 'Enregistrer pour revoir'}
                        className={`flex h-8 w-8 items-center justify-center rounded-[10px] border transition active:scale-95 ${
                          isSaved
                            ? 'border-[var(--exercices)]/45 bg-[var(--exercices-soft)] text-[var(--exercices)]'
                            : 'border-[var(--outline)] bg-[var(--surface)] text-[var(--subtle)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" strokeWidth={1.8} fill={isSaved ? 'currentColor' : 'none'} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Source lesson context when reviewing mistakes */}
                {session.isMistakeReview && (q.lessonTitle || q.moduleTitle) && (
                  <p className="mt-2 text-xs font-medium text-[var(--exercices)]">
                    Cours : {q.lessonTitle || q.moduleTitle}
                  </p>
                )}

                {/* Question Prompt */}
                <h3 className="mt-3 text-[16.5px] sm:text-[17.5px] font-semibold leading-snug text-[var(--ink)]">
                  {q.prompt}
                </h3>

                {/* Answer Options (aligned circles/squares, clear selected state) */}
                <div className="mt-4 space-y-2">
                  {q.options.map((optText, optIdx) => {
                    const isChosen = selected.includes(optIdx);
                    const isCorrect = q.correctIndices.includes(optIdx);
                    const letter = indexToLetter(optIdx);

                    let cardStateClass =
                      'border-[var(--outline)] bg-[var(--surface)] hover:border-[var(--exercices)]/55';
                    let badgeClass = 'bg-[var(--surface-variant)] text-[var(--muted)]';
                    let rightTag: string | null = null;
                    let rightTagClass = '';

                    if (!submitted) {
                      if (isChosen) {
                        cardStateClass =
                          'border-[var(--exercices)] bg-[var(--exercices-soft)]';
                        badgeClass = 'bg-[var(--exercices)] text-white dark:text-[#140F11]';
                      }
                    } else if (isChosen && isCorrect) {
                      cardStateClass =
                        'border-[var(--success)]/70 bg-[var(--success-soft)]/70';
                      badgeClass = 'bg-[var(--success)] text-white dark:text-[#140F11]';
                      rightTag = 'Exact';
                      rightTagClass = 'text-[var(--success)]';
                    } else if (!isChosen && isCorrect) {
                      cardStateClass =
                        'border-[var(--success)]/60 border-dashed bg-[var(--success-soft)]/35';
                      badgeClass = 'bg-[var(--success)]/15 text-[var(--success)]';
                      rightTag = 'Attendue';
                      rightTagClass = 'text-[var(--success)]';
                    } else if (isChosen && !isCorrect) {
                      cardStateClass =
                        'border-[var(--mistake)]/70 bg-[var(--mistake-soft)]/70';
                      badgeClass = 'bg-[var(--mistake)] text-white';
                      rightTag = 'Ton choix';
                      rightTagClass = 'text-[var(--mistake)]';
                    } else {
                      cardStateClass = 'border-[var(--outline)] bg-[var(--surface)] opacity-80';
                      badgeClass = 'bg-[var(--surface-variant)] text-[var(--subtle)]';
                    }

                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={submitted}
                        onClick={() => toggleOption(q, optIdx)}
                        className={`flex min-h-[52px] w-full items-center gap-3 rounded-[14px] border px-3.5 py-2.5 text-left transition-colors duration-150 ${cardStateClass} ${
                          !submitted ? 'active:scale-[0.99]' : 'cursor-default'
                        }`}
                      >
                        {/* Letter Badge: Circle for QCU, Rounded Square for QCM */}
                        <span
                          className={`flex h-7.5 w-7.5 shrink-0 items-center justify-center font-mono-num text-xs font-bold transition-colors ${
                            isQcm ? 'rounded-[8px]' : 'rounded-full'
                          } ${badgeClass}`}
                        >
                          {letter}
                        </span>

                        <span className="flex-1 text-[14.5px] leading-snug text-[var(--ink)]">
                          {optText}
                        </span>

                        {/* Right Indicator */}
                        {submitted ? (
                          rightTag ? (
                            <span className={`shrink-0 text-xs font-semibold whitespace-nowrap ${rightTagClass}`}>
                              {rightTag}
                            </span>
                          ) : null
                        ) : isQcm ? (
                          <span
                            className={`flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-[6px] border-2 transition-colors ${
                              isChosen
                                ? 'border-[var(--exercices)] bg-[var(--exercices)] text-white dark:text-[#140F11]'
                                : 'border-[var(--outline)]'
                            }`}
                            aria-hidden="true"
                          >
                            {isChosen && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                          </span>
                        ) : (
                          <span
                            className={`flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                              isChosen
                                ? 'border-[var(--exercices)] bg-[var(--exercices)] text-white dark:text-[#140F11]'
                                : 'border-[var(--outline)]'
                            }`}
                            aria-hidden="true"
                          >
                            {isChosen && <Check className="h-3 w-3 stroke-[3]" />}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Calm distinct "Je ne sais pas · ما عرفتش" option toggle */}
                {!submitted && (
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={() => toggleIdk(q)}
                      aria-pressed={isIdk}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-[12px] border px-3 text-xs font-semibold transition active:scale-[0.98] ${
                        isIdk
                          ? 'border-[var(--profil)] bg-[var(--profil-soft)] text-[var(--profil)]'
                          : 'border-[var(--outline)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--profil)]/60 hover:text-[var(--ink)]'
                      }`}
                    >
                      <HelpCircle className="h-3.5 w-3.5" strokeWidth={1.8} />
                      <span>Je ne sais pas · ما عرفتش</span>
                    </button>
                  </div>
                )}

                {/* Calm Explanation Block separated by a clean hairline divider */}
                {submitted && parsedExp && (
                  <div className="mt-5 border-t border-[var(--outline)] pt-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          outcome === 'exact'
                            ? 'text-[var(--success)]'
                            : outcome === 'wrong'
                            ? 'text-[var(--mistake)]'
                            : outcome === 'idk'
                            ? 'text-[var(--profil)]'
                            : 'text-[var(--warning)]'
                        }`}
                      >
                        {outcome === 'exact'
                          ? 'Bien joué · Explication'
                          : outcome === 'wrong'
                          ? 'Explication · Bonne réponse'
                          : outcome === 'idk'
                          ? 'À apprendre · Je ne sais pas'
                          : 'À retenir · Sans réponse'}
                      </span>
                      <span className="font-mono-num text-[11px] font-semibold text-[var(--muted)]">
                        Rép. <strong className="text-[var(--ink)]">{correctLetters || '—'}</strong>
                      </span>
                    </div>

                    {/* Contrast strip when wrong */}
                    {outcome === 'wrong' && (
                      <div className="rounded-[12px] bg-[var(--surface-variant)]/70 px-3 py-2 font-mono-num text-xs font-medium text-[var(--ink)]">
                        Ton choix : <span className="font-bold text-[var(--mistake)]">{chosenLetters}</span>
                        <span className="mx-2 text-[var(--subtle)]">→</span>
                        Attendue : <span className="font-bold text-[var(--success)]">{correctLetters}</span>
                      </div>
                    )}

                    {/* Parsed Bullet Items (FR) */}
                    {parsedExp.items.length > 0 && (
                      <ul className="space-y-2">
                        {parsedExp.items.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2.5 text-sm leading-relaxed text-[var(--muted)]">
                            {item.letter && (
                              <span
                                className={`mt-0.5 flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-[6px] font-mono-num text-[11px] font-bold ${
                                  item.isTrue === true
                                    ? 'bg-[var(--success-soft)] text-[var(--success)]'
                                    : item.isTrue === false
                                    ? 'bg-[var(--mistake-soft)] text-[var(--mistake)]'
                                    : 'bg-[var(--surface-variant)] text-[var(--ink)]'
                                }`}
                              >
                                {item.letter}
                              </span>
                            )}
                            <span>
                              {item.statusLabel && (
                                <strong
                                  className={`mr-1 font-semibold ${
                                    item.isTrue === true
                                      ? 'text-[var(--success)]'
                                      : item.isTrue === false
                                      ? 'text-[var(--mistake)]'
                                      : 'text-[var(--ink)]'
                                  }`}
                                >
                                  ({item.statusLabel})
                                </strong>
                              )}
                              {item.french}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Clean French Body */}
                    {parsedExp.frenchBody && (
                      <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--muted)]">
                        {parsedExp.frenchBody}
                      </p>
                    )}

                    {/* Fallback if no explanation stored */}
                    {!parsedExp.frenchBody && parsedExp.items.length === 0 && !parsedExp.arabicTip && (
                      <p className="text-sm text-[var(--subtle)] italic">
                        La bonne réponse est {correctLetters || 'indiquée ci-dessus'}.
                      </p>
                    )}

                    {/* Calm RTL Arabic Tip Note */}
                    {showArabicTips && parsedExp.arabicTip && (
                      <div
                        dir="rtl"
                        className="rounded-[14px] border border-[var(--gold)]/45 bg-[var(--gold-soft)] px-4 py-3 text-right text-[var(--gold-ink)]"
                      >
                        <p className="font-arabic text-xs font-bold opacity-85">شرح مختصر</p>
                        <p className="mt-1 whitespace-pre-line font-arabic text-[15px] leading-[1.75]">
                          {parsedExp.arabicTip}
                        </p>
                      </div>
                    )}

                    {/* Honest Lesson Source Link + Quiet Student Report Button */}
                    <div className="space-y-2 border-t border-[var(--outline)] pt-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-[var(--subtle)]">
                          {q.lessonTitle ? `Source : ${q.lessonTitle}` : q.moduleTitle ? `Source : ${q.moduleTitle}` : ''}
                        </span>
                        <div className="flex shrink-0 items-center gap-3">
                          {onReadCourse && (q.lessonId || q.moduleId) && (
                            <button
                              type="button"
                              onClick={() =>
                                onReadCourse(q.lessonId, q.moduleId, {
                                  questionId: q.id,
                                  answers,
                                  idkIds: Array.from(idkIds),
                                  submitted,
                                })
                              }
                              className="inline-flex items-center gap-1 font-semibold text-[var(--exercices)] hover:underline"
                            >
                              <BookOpen className="h-3.5 w-3.5" strokeWidth={1.8} />
                              <span>Lire le cours</span>
                            </button>
                          )}
                          {reporterUid && !reportedQIds.has(q.id) && (
                            <button
                              type="button"
                              onClick={() => {
                                setReportingQId((prev) => (prev === q.id ? null : q.id));
                                setReportReason('wrong_answer');
                                setReportNote('');
                              }}
                              className="inline-flex items-center gap-1 font-medium text-[var(--subtle)] hover:text-[var(--mistake)]"
                            >
                              <Flag className="h-3 w-3" strokeWidth={1.8} />
                              <span>Signaler</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {reportFeedback[q.id] && (
                        <p className="text-[11px] font-medium text-[var(--muted)]">
                          {reportFeedback[q.id]}
                        </p>
                      )}

                      {reportingQId === q.id && (
                        <div className="space-y-2 rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] p-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {(Object.keys(REPORT_REASON_LABELS) as ReportReason[]).map((reasonKey) => (
                              <button
                                key={reasonKey}
                                type="button"
                                onClick={() => setReportReason(reasonKey)}
                                className={`rounded-[8px] px-2 py-1 text-[11px] font-semibold transition ${
                                  reportReason === reasonKey
                                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                                    : 'border border-[var(--outline)] bg-[var(--surface)] text-[var(--muted)]'
                                }`}
                              >
                                {REPORT_REASON_LABELS[reasonKey]}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            maxLength={400}
                            value={reportNote}
                            onChange={(e) => setReportNote(e.target.value)}
                            placeholder="Précision courte (optionnel)"
                            className="w-full rounded-[10px] border border-[var(--outline)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--primary)]"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setReportingQId(null)}
                              className="rounded-[8px] px-2.5 py-1 text-[11px] font-medium text-[var(--muted)]"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              disabled={reportSending}
                              onClick={() => void handleSubmitReport(q)}
                              className="rounded-[8px] bg-[var(--primary)] px-3 py-1 text-[11px] font-bold text-[var(--on-primary)] disabled:opacity-50"
                            >
                              {reportSending ? 'Envoi…' : 'Envoyer'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </article>
          );
        })}

        {/* Post-submit Review Footer */}
        {submitted && (
          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            {onRetryMistakesOnly && mistakeQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => onRetryMistakesOnly(mistakeQuestions)}
                className="mc-btn-primary flex-1 min-w-[210px]"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={1.8} />
                <span>Revoir les erreurs ({mistakeQuestions.length})</span>
              </button>
            )}
            {onNewSeriesSameLesson && (session.lessonId || session.moduleId) && (
              <button
                type="button"
                onClick={() => onNewSeriesSameLesson(session.lessonId, session.moduleId)}
                className="mc-btn-secondary flex-1 min-w-[170px]"
              >
                <span>Nouvelle série</span>
              </button>
            )}
            {canOpenCourse && (
              <button
                type="button"
                onClick={() =>
                  onReadCourse?.(session.lessonId, session.moduleId, {
                    answers,
                    idkIds: Array.from(idkIds),
                    submitted,
                  })
                }
                className="mc-btn-secondary flex-1 min-w-[150px]"
              >
                <BookOpen className="h-4 w-4" strokeWidth={1.8} />
                <span>Retour au cours</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRestart}
              className="mc-btn-secondary flex-1 min-w-[150px]"
            >
              <RotateCcw className="h-4 w-4" strokeWidth={1.8} />
              <span>Refaire la série</span>
            </button>
            <button
              type="button"
              onClick={onBackToModules || onExit}
              className="mc-btn-secondary flex-1 min-w-[150px]"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.8} />
              <span>Retour aux modules</span>
            </button>
          </div>
        )}
      </main>

      {/* Fixed Thumb-Zone Primary Action Bar while solving */}
      {!submitted && !keyboardOpen && (
        <div
          style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
          className="elevation-bar fixed inset-x-0 bottom-0 z-30 px-4 pt-3"
        >
          <div className="mx-auto flex max-w-[780px] flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p
              dir="rtl"
              className="text-center font-arabic text-xs font-medium text-[var(--muted)] tabular-nums sm:text-right"
            >
              جاوبتي على <strong className="font-mono-num text-[var(--ink)]">{answeredCount}</strong> من{' '}
              <strong className="font-mono-num text-[var(--ink)]">{total}</strong>
            </p>
            <button
              type="button"
              onClick={requestSubmit}
              className="mc-btn-primary w-full sm:w-auto sm:min-w-[260px]"
            >
              <Send className="h-4 w-4" strokeWidth={1.8} />
              <span className="tabular-nums">
                Soumettre et corriger ({answeredCount}/{total})
              </span>
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmKind === 'exit'}
        title={onDraftChange ? 'Mettre la série en pause ?' : 'Quitter sans enregistrer ?'}
        description={
          onDraftChange ? (
            <p>
              Vos {answeredCount} réponse{answeredCount > 1 ? 's' : ''} pour{' '}
              <strong className="font-semibold text-[var(--ink)]">
                « {session.title} »
              </strong>{' '}
              sont sauvegardées localement. Vous pourrez reprendre exactement où vous étiez.
            </p>
          ) : (
            <p>
              Vos {answeredCount} réponse{answeredCount > 1 ? 's' : ''} en cours pour{' '}
              <strong className="font-semibold text-[var(--ink)]">
                « {session.title} »
              </strong>{' '}
              ne seront pas enregistrées.
            </p>
          )
        }
        safeLabel="Rester ici"
        confirmLabel={onDraftChange ? 'Sauvegarder et quitter' : 'Quitter sans enregistrer'}
        intent={onDraftChange ? 'primary' : 'destructive'}
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => {
          setConfirmKind(null);
          onDraftChange?.({ answers, idkIds: Array.from(idkIds) });
          onFlushDraft?.({
            answeredCount,
            total,
            answersMap: answers,
          });
          onExit();
        }}
      />

      <ConfirmDialog
        open={confirmKind === 'submit'}
        title={session.isMockExam ? 'Soumettre l’examen ?' : 'Soumettre la série ?'}
        description={
          <p>
            Il reste {total - answeredCount} question{total - answeredCount > 1 ? 's' : ''} sans
            réponse dans{' '}
            <strong className="font-semibold text-[var(--ink)]">
              « {session.title} »
            </strong>
            . Les réponses envoyées seront corrigées immédiatement.
          </p>
        }
        extraAction={{
          label: 'Aller à la première question sans réponse',
          onClick: () => {
            setConfirmKind(null);
            jumpToFirstUnanswered();
          },
        }}
        safeLabel="Continuer"
        confirmLabel={session.isMockExam ? 'Soumettre l’examen' : 'Soumettre la série'}
        intent="primary"
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => {
          setConfirmKind(null);
          clearQuizDraftAnswers(session.id);
          void handleSubmit();
        }}
      />

      <ConfirmDialog
        open={confirmKind === 'restart'}
        title="Recommencer la série ?"
        description={
          <p>
            Les réponses actuelles de{' '}
            <strong className="font-semibold text-[var(--ink)]">
              « {session.title} »
            </strong>{' '}
            seront effacées pour repartir de zéro.
          </p>
        }
        safeLabel="Annuler"
        confirmLabel="Recommencer la série"
        intent="destructive"
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => {
          setConfirmKind(null);
          handleRestart();
        }}
      />
    </div>
  );
};
