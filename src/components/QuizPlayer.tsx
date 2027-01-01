import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  Clock,
  HelpCircle,
  MinusCircle,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import type { ActiveQuizSession, Question } from '../types';
import { parseExplanation } from '../lib/explanations';
import { formatCountdown, formatMoroccanGrade, indexToLetter } from '../lib/sanitize';
import { ConfirmDialog } from './ConfirmDialog';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';
import { LevelUpChevrons, VerifyCheckIcon } from './MicroMotions';
import {
  clearQuizDraftAnswers,
  readQuizDraftAnswers,
  writeQuizDraftAnswers,
} from '../lib/localCache';

type QuestionOutcome = 'exact' | 'wrong' | 'skipped' | 'idk';

interface QuizPlayerProps {
  session: ActiveQuizSession;
  showArabicTips?: boolean;
  initialAnswers?: Record<string, number[]>;
  initialIdkIds?: string[];
  bookmarkedQuestionIds?: Set<string>;
  onToggleQuestionBookmark?: (q: Question) => void;
  onDraftChange?: (draft: { answers: Record<string, number[]>; idkIds: string[] }) => void;
  onMistakesUpdated?: (outcomes: Record<string, QuestionOutcome>) => void;
  onRetryMistakesOnly?: (wrongQs: Question[]) => void;
  onNewSeriesSameLesson?: (lessonId?: string, moduleId?: string) => void;
  onExit: () => void;
  onBackToModules?: () => void;
  onReadCourse?: (lessonId?: string, moduleId?: string) => void;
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
}

function evaluateQuestion(q: Question, selected: number[] | undefined): QuestionOutcome {
  if (!selected || selected.length === 0) return 'skipped';
  const expected = [...new Set(q.correctIndices)].sort((a, b) => a - b);
  const chosen = [...new Set(selected)].sort((a, b) => a - b);
  if (expected.length !== chosen.length) return 'wrong';
  return expected.every((v, i) => v === chosen[i]) ? 'exact' : 'wrong';
}

export const QuizPlayer: React.FC<QuizPlayerProps> = ({
  session,
  showArabicTips = true,
  initialAnswers,
  initialIdkIds,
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
  const [submitted, setSubmitted] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [activeCardIdx, setActiveCardIdx] = useState(0);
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
  const submittedRef = useRef(false);

  const total = session.questions.length;

  const answeredCount = useMemo(
    () =>
      session.questions.filter((q) => (answers[q.id]?.length || 0) > 0 || idkIds.has(q.id)).length,
    [session.questions, answers, idkIds]
  );

  const progressPct = total > 0 ? Math.round((answeredCount / total) * 100) : 0;

  const outcomes = useMemo(() => {
    const map: Record<string, QuestionOutcome> = {};
    let exact = 0;
    let wrong = 0;
    let idk = 0;
    let skipped = 0;
    for (const q of session.questions) {
      if (idkIds.has(q.id)) {
        map[q.id] = 'idk';
        idk += 1;
      } else {
        const outcome = evaluateQuestion(q, answers[q.id]);
        map[q.id] = outcome;
        if (outcome === 'exact') exact += 1;
        else if (outcome === 'wrong') wrong += 1;
        else skipped += 1;
      }
    }
    return { map, exact, wrong, idk, skipped };
  }, [session.questions, answers, idkIds]);

  const mistakeQuestions = useMemo(
    () =>
      session.questions.filter((q) => {
        const o = outcomes.map[q.id];
        return o === 'wrong' || o === 'idk';
      }),
    [session.questions, outcomes.map]
  );

  const percentScore = total > 0 ? Math.round((outcomes.exact / total) * 100) : 0;
  const grade20 = formatMoroccanGrade(outcomes.exact, total);

  const tier = useMemo(() => {
    if (percentScore >= 85) {
      return {
        label: 'Excellence',
        caption: 'Très bonne maîtrise de cette série. Continuez ainsi.',
        bgClass: 'tier-excellence',
        ringColor: '#D4AF6A',
        trackColor: 'rgba(212, 175, 106, 0.24)',
      };
    }
    if (percentScore >= 60) {
      return {
        label: 'Objectif atteint',
        caption: 'Solide base acquise. Revoyez les quelques nuances manquées.',
        bgClass: 'tier-atteint',
        ringColor: '#4CC99B',
        trackColor: 'rgba(76, 201, 155, 0.24)',
      };
    }
    if (percentScore >= 40) {
      return {
        label: 'En progression',
        caption: 'Les notions clés prennent forme. Reprenez les explications ci-dessous.',
        bgClass: 'tier-progression',
        ringColor: '#FBBF24',
        trackColor: 'rgba(251, 191, 36, 0.24)',
      };
    }
    return {
      label: 'À retravailler',
      caption: 'Relisez le cours correspondant puis retentez la série.',
      bgClass: 'tier-retravailler',
      ringColor: '#FF9A9A',
      trackColor: 'rgba(255, 154, 154, 0.24)',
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

    const outcomeMap: Record<string, QuestionOutcome> = {};
    let exactScore = 0;
    for (const q of session.questions) {
      if (idkIds.has(q.id)) {
        outcomeMap[q.id] = 'idk';
      } else {
        const o = evaluateQuestion(q, answers[q.id]);
        outcomeMap[q.id] = o;
        if (o === 'exact') exactScore += 1;
      }
    }
    const ansCount = session.questions.filter(
      (q) => (answers[q.id]?.length || 0) > 0 || idkIds.has(q.id)
    ).length;

    clearQuizDraftAnswers(session.id);
    onMistakesUpdated?.(outcomeMap);

    window.setTimeout(() => {
      summaryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);

    try {
      await onSaveAttempt({
        score: exactScore,
        total: session.questions.length,
        answeredCount: ansCount,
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

  // Animated circular SVG percentage ring metrics
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - percentScore / 100);

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--ink)]">
      {/* Sticky Deep Emerald Focus Header (#063226) with safe-area top padding */}
      <header
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className="sticky top-0 z-40 bg-[#063226] text-[#FFFEFA] shadow-md"
      >
        <div className="mx-auto flex max-w-[860px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={requestExit}
              aria-label="Quitter le quiz (Échap)"
              title="Retour"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[#FFFEFA] transition hover:bg-white/20"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-sm sm:text-base font-bold text-[#FFFEFA]">
                {session.title}
              </h1>
              <p className="text-xs text-[#E1EFE7]/80 tabular-nums">
                {answeredCount} / {total} répondue{answeredCount > 1 ? 's' : ''}
                {session.subtitle ? ` · ${session.subtitle}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {session.isMockExam && !submitted && (
              <div
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 font-mono-num text-sm font-bold tabular-nums ${
                  secondsLeft <= 120
                    ? 'bg-[#B33232] text-white'
                    : 'bg-white/12 text-[#F2D79A]'
                }`}
              >
                <Clock className="h-4 w-4" />
                <span>{formatCountdown(secondsLeft)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Smooth Gold Progress Bar */}
        <div className="h-1 w-full bg-white/12">
          <div
            className="h-full bg-gradient-to-r from-[#D4AF6A] to-[#F5D892] transition-all duration-300"
            style={{ width: `${submitted ? 100 : progressPct}%` }}
          />
        </div>
      </header>

      {/* Main Quiz Stack (max-width: 820px centered) */}
      <main className={`mx-auto max-w-[820px] space-y-5 px-4 py-6 sm:px-6 ${!submitted ? 'pb-28' : 'pb-16'}`}>
        {/* 4-Tier Semantic Score Summary Dashboard on Submit */}
        {submitted && (
          <section
            ref={summaryRef}
            className={`${tier.bgClass} mc-animate-in rounded-[28px] p-6 sm:p-8 text-white shadow-xl border border-white/15`}
          >
            <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col items-center gap-5 sm:flex-row">
                {/* Animated Circular SVG Percentage Ring */}
                <div className="relative h-28 w-28 shrink-0">
                  <svg className="h-28 w-28 -rotate-90" viewBox="0 0 112 112" aria-hidden="true">
                    <circle
                      cx="56"
                      cy="56"
                      r={radius}
                      fill="none"
                      stroke={tier.trackColor}
                      strokeWidth="10"
                    />
                    <circle
                      cx="56"
                      cy="56"
                      r={radius}
                      fill="none"
                      stroke={tier.ringColor}
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                      style={{ transition: 'stroke-dashoffset 700ms cubic-bezier(0.16, 1, 0.3, 1)' }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-mono-num text-2xl font-bold text-white tabular-nums">
                      {percentScore}%
                    </span>
                  </div>
                </div>

                <div className="text-center sm:text-left">
                  <p className="text-xs font-semibold tracking-wide text-white/80">
                    Bilan de la session
                  </p>
                  <h2 className="mt-1 flex items-center justify-center gap-2 font-display text-2xl sm:justify-start sm:text-3xl font-bold text-white">
                    {percentScore >= 60 && (
                      <LevelUpChevrons
                        size={24}
                        animate={justSubmitted}
                        className="text-[#F5D892]"
                      />
                    )}
                    <span>{tier.label}</span>
                  </h2>
                  <p className="mt-1 max-w-sm text-sm text-white/85">{tier.caption}</p>
                  <p className="mt-2 font-mono-num text-lg sm:text-xl font-bold text-[#F5D892] tabular-nums">
                    {outcomes.exact} bonne{outcomes.exact > 1 ? 's' : ''} réponse
                    {outcomes.exact > 1 ? 's' : ''} sur {total} · Note : {grade20}
                  </p>
                  <p className="mt-1 text-[11.5px] text-white/75">
                    Calcul : {outcomes.exact} ÷ {total} × 20 · Les questions sans réponse comptent
                    comme 0.
                  </p>
                </div>
              </div>

              {(outcomes.wrong > 0 || outcomes.idk > 0 || outcomes.skipped > 0) && (
                <button
                  type="button"
                  onClick={scrollToFirstError}
                  className="inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-2xl bg-white/15 px-5 py-3 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/25 whitespace-nowrap"
                >
                  <ArrowDown className="h-4 w-4" />
                  <span>Revoir la 1re erreur</span>
                </button>
              )}
            </div>

            {/* Proportional Distribution Bar */}
            <div className="mt-6 flex h-3 w-full overflow-hidden rounded-full bg-black/25">
              {outcomes.exact > 0 && (
                <div
                  className="h-full bg-[#4ADE80] transition-all duration-500"
                  style={{ width: `${(outcomes.exact / Math.max(1, total)) * 100}%` }}
                  title={`Exactes: ${outcomes.exact}`}
                />
              )}
              {outcomes.wrong > 0 && (
                <div
                  className="h-full bg-[#FF6B6B] transition-all duration-500"
                  style={{ width: `${(outcomes.wrong / Math.max(1, total)) * 100}%` }}
                  title={`Erreurs: ${outcomes.wrong}`}
                />
              )}
              {outcomes.idk > 0 && (
                <div
                  className="h-full bg-[#C4B5FD] transition-all duration-500"
                  style={{ width: `${(outcomes.idk / Math.max(1, total)) * 100}%` }}
                  title={`Je ne sais pas: ${outcomes.idk}`}
                />
              )}
              {outcomes.skipped > 0 && (
                <div
                  className="h-full bg-[#FBBF24] transition-all duration-500"
                  style={{ width: `${(outcomes.skipped / Math.max(1, total)) * 100}%` }}
                  title={`Sans réponse: ${outcomes.skipped}`}
                />
              )}
            </div>

            {/* Metric Tiles */}
            <div className={`mt-4 grid gap-3 ${outcomes.idk > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
              <div className="rounded-2xl bg-white/12 p-3.5 text-center backdrop-blur-sm">
                <p className="font-mono-num text-xl sm:text-2xl font-bold text-[#86EFAC] tabular-nums">
                  {outcomes.exact}
                </p>
                <p className="mt-0.5 text-xs font-medium text-white/85">Exactes</p>
              </div>
              <div className="rounded-2xl bg-white/12 p-3.5 text-center backdrop-blur-sm">
                <p className="font-mono-num text-xl sm:text-2xl font-bold text-[#FCA5A5] tabular-nums">
                  {outcomes.wrong}
                </p>
                <p className="mt-0.5 text-xs font-medium text-white/85">Erreurs</p>
              </div>
              {outcomes.idk > 0 && (
                <div className="rounded-2xl bg-white/12 p-3.5 text-center backdrop-blur-sm">
                  <p className="font-mono-num text-xl sm:text-2xl font-bold text-[#DDD6FE] tabular-nums">
                    {outcomes.idk}
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-white/85">Je ne sais pas</p>
                </div>
              )}
              <div className="rounded-2xl bg-white/12 p-3.5 text-center backdrop-blur-sm">
                <p className="font-mono-num text-xl sm:text-2xl font-bold text-[#FDE68A] tabular-nums">
                  {outcomes.skipped}
                </p>
                <p className="mt-0.5 text-xs font-medium text-white/85">Sans réponse</p>
              </div>
            </div>

            {/* Clear Next Steps directly after Bilan */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
              {onRetryMistakesOnly && mistakeQuestions.length > 0 && (
                <button
                  type="button"
                  onClick={() => onRetryMistakesOnly(mistakeQuestions)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#F5D892] px-4 text-xs font-bold text-[#1B1A0D] transition hover:opacity-95 active:scale-95"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Revoir les erreurs ({mistakeQuestions.length})</span>
                </button>
              )}
              {onNewSeriesSameLesson && (session.lessonId || session.moduleId) && (
                <button
                  type="button"
                  onClick={() => onNewSeriesSameLesson(session.lessonId, session.moduleId)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white/20 px-4 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/28 active:scale-95"
                >
                  <span>Nouvelle série du cours</span>
                </button>
              )}
              {canOpenCourse && (
                <button
                  type="button"
                  onClick={() => onReadCourse?.(session.lessonId, session.moduleId)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white/15 px-4 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/24 active:scale-95"
                >
                  <BookOpen className="h-4 w-4" />
                  <span>Retour au cours</span>
                </button>
              )}
              <button
                type="button"
                onClick={onBackToModules || onExit}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/25 bg-white/8 px-4 text-xs font-bold text-white transition hover:bg-white/18 active:scale-95"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Retour aux modules</span>
              </button>
            </div>

            {saveNotice && (
              <p role="status" aria-live="polite" className="mt-4 text-center text-xs text-white/80">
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
          const topStripeColor = submitted
            ? outcome === 'exact'
              ? 'bg-[var(--success)]'
              : outcome === 'wrong'
              ? 'bg-[var(--danger)]'
              : outcome === 'idk'
              ? 'bg-[var(--violet)]'
              : 'bg-[var(--warning)]'
            : 'bg-transparent';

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

          const diffBadgeClass =
            q.difficulty === 'Facile'
              ? 'bg-[var(--success-soft)] text-[var(--success)]'
              : q.difficulty === 'Difficile'
              ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
              : 'bg-[var(--warning-soft)] text-[var(--warning)]';

          return (
            <article
              key={q.id}
              data-qindex={qIdx}
              ref={(el) => {
                cardRefs.current[qIdx] = el;
              }}
              className={`mc-card overflow-hidden rounded-[26px] transition-shadow duration-300 ${
                highlightedQId === q.id
                  ? 'ring-2 ring-[var(--warning)] shadow-[0_0_0_4px_rgba(212,175,106,0.28)]'
                  : ''
              }`}
            >
              {/* Top 4px Semantic Stripe after submit */}
              <div className={`h-1 w-full transition-colors duration-300 ${topStripeColor}`} />

              <div className="p-5 sm:p-7">
                {/* Chips Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-[var(--surface-variant)] px-2.5 py-1 font-mono-num text-xs font-bold text-[var(--ink)] tabular-nums">
                      Q{qIdx + 1}/{total}
                    </span>

                    <span
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        isQcm
                          ? 'bg-[var(--violet-soft)] text-[var(--violet)]'
                          : 'bg-[var(--info-soft)] text-[var(--info)]'
                      }`}
                    >
                      {isQcm ? 'QCM (multiples)' : 'QCU (1 choix)'}
                    </span>

                    <span className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${diffBadgeClass}`}>
                      {q.difficulty}
                    </span>
                  </div>

                  {/* Live Selection or Final Outcome Badge + Bookmark */}
                  <div className="flex items-center gap-1.5">
                    {!submitted ? (
                      isIdk ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--violet-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--violet)]">
                          <HelpCircle className="h-3.5 w-3.5" />
                          Je ne sais pas
                        </span>
                      ) : selected.length > 0 ? (
                        <span className="rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--primary)] tabular-nums">
                          {isQcm
                            ? `${selected.length} choisie${selected.length > 1 ? 's' : ''}`
                            : 'Choisie'}
                        </span>
                      ) : null
                    ) : outcome === 'exact' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--success-soft)] px-2.5 py-1 text-xs font-bold text-[var(--success)]">
                        <VerifyCheckIcon
                          size={14}
                          done
                          animate={justSubmitted}
                          withTicks={justSubmitted && percentScore >= 85}
                        />
                        Exact
                      </span>
                    ) : outcome === 'wrong' ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 py-1 text-xs font-bold text-[var(--danger)]">
                        <XCircle className="h-3.5 w-3.5" />
                        Erreur
                      </span>
                    ) : outcome === 'idk' ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--violet-soft)] px-2.5 py-1 text-xs font-bold text-[var(--violet)]">
                        <HelpCircle className="h-3.5 w-3.5" />
                        Je ne sais pas
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-2.5 py-1 text-xs font-bold text-[var(--warning)]">
                        <MinusCircle className="h-3.5 w-3.5" />
                        Sans réponse
                      </span>
                    )}

                    {onToggleQuestionBookmark && (
                      <button
                        type="button"
                        onClick={() => onToggleQuestionBookmark(q)}
                        aria-label={isSaved ? 'Retirer des favoris' : 'Enregistrer la question'}
                        title={isSaved ? 'Question enregistrée' : 'Enregistrer pour revoir'}
                        className={`flex h-8 w-8 items-center justify-center rounded-lg border transition active:scale-95 ${
                          isSaved
                            ? 'border-[var(--primary)]/40 bg-[var(--primary-soft)] text-[var(--primary)]'
                            : 'border-[var(--outline-soft)] bg-[var(--surface)] text-[var(--subtle)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Bookmark className="h-4 w-4" fill={isSaved ? 'currentColor' : 'none'} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Source lesson context when reviewing mistakes */}
                {session.isMistakeReview && (q.lessonTitle || q.moduleTitle) && (
                  <p className="mt-2.5 text-[11.5px] font-semibold text-[var(--primary)]">
                    Cours : {q.lessonTitle || q.moduleTitle}
                  </p>
                )}

                {/* Question Prompt */}
                <h3 className="mt-3.5 font-display text-[17px] sm:text-lg font-bold leading-snug text-[var(--ink)]">
                  {q.prompt}
                </h3>

                {/* Answer Options (min-height 54px) */}
                <div className="mt-5 space-y-2.5">
                  {q.options.map((optText, optIdx) => {
                    const isChosen = selected.includes(optIdx);
                    const isCorrect = q.correctIndices.includes(optIdx);
                    const letter = indexToLetter(optIdx);

                    let cardStateClass =
                      'border-[var(--outline-soft)] bg-[var(--surface)] hover:border-[var(--primary)]/50';
                    let badgeClass = 'bg-[var(--surface-variant)] text-[var(--muted)]';
                    let rightTag: string | null = null;
                    let rightTagClass = '';

                    if (!submitted) {
                      if (isChosen) {
                        cardStateClass =
                          'border-[var(--primary)] bg-[var(--primary-soft)] shadow-sm';
                        badgeClass = 'bg-[var(--primary)] text-[var(--on-primary)]';
                      }
                    } else if (isChosen && isCorrect) {
                      cardStateClass =
                        'border-[var(--success)] bg-[var(--success-soft)]';
                      badgeClass = 'bg-[var(--success)] text-white';
                      rightTag = 'Exact';
                      rightTagClass = 'text-[var(--success)]';
                    } else if (!isChosen && isCorrect) {
                      cardStateClass =
                        'border-[var(--success)]/70 border-dashed bg-[var(--success-soft)]/45';
                      badgeClass = 'bg-[var(--success)]/18 text-[var(--success)]';
                      rightTag = 'Attendue';
                      rightTagClass = 'text-[var(--success)]';
                    } else if (isChosen && !isCorrect) {
                      cardStateClass =
                        'border-[var(--danger)] bg-[var(--danger-soft)]';
                      badgeClass = 'bg-[var(--danger)] text-white';
                      rightTag = 'Ton choix';
                      rightTagClass = 'text-[var(--danger)]';
                    } else {
                      cardStateClass = 'border-[var(--outline)]/80 bg-[var(--surface)]';
                      badgeClass = 'bg-[var(--surface-variant)] text-[var(--ink)]';
                    }

                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={submitted}
                        onClick={() => toggleOption(q, optIdx)}
                        className={`flex min-h-[54px] w-full items-center gap-3.5 rounded-2xl border-2 px-4 py-3 text-left transition-all duration-150 ${cardStateClass} ${
                          !submitted ? 'active:scale-[0.995]' : 'cursor-default'
                        }`}
                      >
                        {/* Letter Badge: Circular for QCU, Rounded Square (8px) for QCM */}
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center font-mono-num text-xs font-bold transition-colors ${
                            isQcm ? 'rounded-[8px]' : 'rounded-full'
                          } ${badgeClass}`}
                        >
                          {letter}
                        </span>

                        <span className="flex-1 text-[15px] leading-snug text-[var(--ink)]">
                          {optText}
                        </span>

                        {/* Right Indicator */}
                        {submitted ? (
                          rightTag ? (
                            <span className={`shrink-0 text-xs font-bold whitespace-nowrap ${rightTagClass}`}>
                              {rightTag}
                            </span>
                          ) : null
                        ) : isQcm ? (
                          /* Checkbox for QCM */
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border-2 transition-colors ${
                              isChosen
                                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                                : 'border-[var(--outline)]'
                            }`}
                            aria-hidden="true"
                          >
                            {isChosen && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                          </span>
                        ) : (
                          /* Radio circle for QCU */
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                              isChosen
                                ? 'border-[var(--primary)]'
                                : 'border-[var(--outline)]'
                            }`}
                            aria-hidden="true"
                          >
                            {isChosen && (
                              <span className="h-3 w-3 rounded-full bg-[var(--primary)]" />
                            )}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* "Je ne sais pas" / "ما عرفتش" option toggle while solving */}
                {!submitted && (
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={() => toggleIdk(q)}
                      aria-pressed={isIdk}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition active:scale-[0.98] ${
                        isIdk
                          ? 'border-[var(--violet)] bg-[var(--violet-soft)] text-[var(--violet)]'
                          : 'border-[var(--outline-soft)] bg-[var(--bg)] text-[var(--subtle)] hover:border-[var(--violet)]/60 hover:text-[var(--ink)]'
                      }`}
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                      <span>Je ne sais pas · ما عرفتش</span>
                    </button>
                  </div>
                )}

                {/* Adaptive Explanation Card after submit */}
                {submitted && parsedExp && (
                  <div
                    className={`mt-5 overflow-hidden rounded-2xl border ${
                      outcome === 'exact'
                        ? 'border-[var(--success)]/40 bg-[var(--success-soft)]/55'
                        : outcome === 'wrong'
                        ? 'border-[var(--danger)]/40 bg-[var(--danger-soft)]/55'
                        : outcome === 'idk'
                        ? 'border-[var(--violet)]/40 bg-[var(--violet-soft)]/55'
                        : 'border-[var(--warning)]/40 bg-[var(--warning-soft)]/55'
                    }`}
                  >
                    {/* Header adapts to real outcome */}
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs font-bold ${
                        outcome === 'exact'
                          ? 'text-[var(--success)]'
                          : outcome === 'wrong'
                          ? 'text-[var(--danger)]'
                          : outcome === 'idk'
                          ? 'text-[var(--violet)]'
                          : 'text-[var(--warning)]'
                      }`}
                    >
                      <span>
                        {outcome === 'exact'
                          ? 'Bien joué · Explication'
                          : outcome === 'wrong'
                          ? 'Explication · Bonne réponse'
                          : outcome === 'idk'
                          ? 'À apprendre · Je ne sais pas'
                          : 'À retenir · Sans réponse'}
                      </span>
                      <span className="rounded-md bg-[var(--surface)]/80 px-2 py-0.5 font-mono-num text-[11px] font-bold text-[var(--ink)]">
                        Rép. {correctLetters || '—'}
                      </span>
                    </div>

                    <div className="space-y-3 border-t border-black/5 bg-[var(--surface)]/75 px-4 py-3.5 dark:border-white/10">
                      {/* Contrast strip when wrong & not skipped */}
                      {outcome === 'wrong' && (
                        <div className="rounded-xl bg-[var(--surface-variant)]/75 px-3 py-2 font-mono-num text-xs font-semibold text-[var(--ink)]">
                          Ton choix : <span className="text-[var(--danger)]">{chosenLetters}</span>
                          <span className="mx-2 text-[var(--subtle)]">→</span>
                          Attendue : <span className="text-[var(--success)]">{correctLetters}</span>
                        </div>
                      )}

                      {/* Parsed Bullet Items (FR) */}
                      {parsedExp.items.length > 0 && (
                        <ul className="space-y-2">
                          {parsedExp.items.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2.5 text-sm leading-relaxed text-[var(--muted)]">
                              {item.letter && (
                                <span
                                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono-num text-xs font-bold ${
                                    item.isTrue === true
                                      ? 'bg-[var(--success-soft)] text-[var(--success)]'
                                      : item.isTrue === false
                                      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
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
                                        ? 'text-[var(--danger)]'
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

                      {/* Separate Golden RTL Arabic Tip Card */}
                      {showArabicTips && parsedExp.arabicTip && (
                        <div
                          dir="rtl"
                          className="rounded-2xl border border-[#D4AF6A] bg-[#F6EBD3] px-4 py-3 text-right text-[#33260C] dark:bg-[#2D2411] dark:text-[#F5D892]"
                        >
                          <p className="font-arabic text-xs font-bold opacity-85">شرح مختصر</p>
                          <p className="mt-1 whitespace-pre-line font-arabic text-[15px] leading-[1.8]">
                            {parsedExp.arabicTip}
                          </p>
                        </div>
                      )}

                      {/* Honest Lesson Source Link (never invents page/paragraph numbers) */}
                      {(q.lessonTitle || (onReadCourse && (q.lessonId || q.moduleId))) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--outline-soft)] pt-2.5 text-xs">
                          <span className="min-w-0 truncate text-[var(--subtle)]">
                            {q.lessonTitle ? `Source : ${q.lessonTitle}` : q.moduleTitle ? `Source : ${q.moduleTitle}` : ''}
                          </span>
                          {onReadCourse && (q.lessonId || q.moduleId) && (
                            <button
                              type="button"
                              onClick={() => onReadCourse(q.lessonId, q.moduleId)}
                              className="inline-flex shrink-0 items-center gap-1 font-bold text-[var(--primary)] hover:underline"
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                              <span>Lire le cours</span>
                            </button>
                          )}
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
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {onRetryMistakesOnly && mistakeQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => onRetryMistakesOnly(mistakeQuestions)}
                className="flex min-h-[52px] flex-1 min-w-[200px] items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-5 text-sm font-bold text-[var(--on-primary)] transition hover:opacity-92"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Revoir uniquement les erreurs ({mistakeQuestions.length})</span>
              </button>
            )}
            {onNewSeriesSameLesson && (session.lessonId || session.moduleId) && (
              <button
                type="button"
                onClick={() => onNewSeriesSameLesson(session.lessonId, session.moduleId)}
                className="flex min-h-[52px] flex-1 min-w-[180px] items-center justify-center gap-2 rounded-2xl border border-[var(--primary)]/45 bg-[var(--primary-soft)] px-5 text-sm font-bold text-[var(--primary)] transition hover:opacity-92"
              >
                <span>Nouvelle série du même cours</span>
              </button>
            )}
            {canOpenCourse && (
              <button
                type="button"
                onClick={() => onReadCourse?.(session.lessonId, session.moduleId)}
                className="flex min-h-[52px] flex-1 min-w-[160px] items-center justify-center gap-2 rounded-2xl border border-[var(--outline)] bg-[var(--surface)] px-5 text-sm font-semibold text-[var(--ink)] transition hover:border-[var(--primary)]"
              >
                <BookOpen className="h-4 w-4" />
                <span>Retour au cours</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRestart}
              className="flex min-h-[52px] flex-1 min-w-[150px] items-center justify-center gap-2 rounded-2xl border border-[var(--outline)] bg-[var(--surface)] px-5 text-sm font-semibold text-[var(--ink)] transition hover:border-[var(--primary)]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Refaire la série</span>
            </button>
            <button
              type="button"
              onClick={onBackToModules || onExit}
              className="flex min-h-[52px] flex-1 min-w-[150px] items-center justify-center gap-2 rounded-2xl border border-[var(--outline)] bg-[var(--surface)] px-5 text-sm font-semibold text-[var(--ink)] transition hover:border-[var(--primary)]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Retour aux modules</span>
            </button>
          </div>
        )}
      </main>

      {/* Fixed Thumb-Zone Primary Action Bar while solving */}
      {!submitted && !keyboardOpen && (
        <div
          style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
          className="elevation-bar fixed inset-x-0 bottom-0 z-30 border-t border-[var(--outline-soft)] bg-[var(--surface)]/95 px-4 pt-3 backdrop-blur-md"
        >
          <div className="mx-auto max-w-[820px]">
            <button
              type="button"
              onClick={requestSubmit}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-6 text-base font-bold text-[var(--on-primary)] shadow-sm transition hover:opacity-92 active:scale-[0.99]"
            >
              <Send className="h-5 w-5" />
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
              <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
                « {session.title} »
              </strong>{' '}
              sont sauvegardées localement. Vous pourrez reprendre exactement où vous étiez.
            </p>
          ) : (
            <p>
              Vos {answeredCount} réponse{answeredCount > 1 ? 's' : ''} en cours pour{' '}
              <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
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
            <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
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
            <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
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
