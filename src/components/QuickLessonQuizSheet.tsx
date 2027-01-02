import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Play, Plus, X } from 'lucide-react';
import type { ActiveQuizSession, CourseModule, Lesson, Question } from '../types';
import { prioritizeQuestions, readExercisePrefs, saveExercisePrefs } from '../lib/studentState';
import { useLanguage } from '../hooks/useLanguage';
import { useBackHandler } from '../hooks/useBackHandler';

interface QuickLessonQuizSheetProps {
  open: boolean;
  lesson: Lesson | null;
  modules: CourseModule[];
  questions: Question[];
  seenCounts?: Record<string, number>;
  uid?: string;
  onClose: () => void;
  onLaunch: (session: ActiveQuizSession) => void;
}

type FormatChoice = 'QCU' | 'QCM' | 'Mixte';

/**
 * Ultra-minimal Liquid Glass sheet launched from inside a lesson (top bar or end of lesson).
 * Displays ONLY: Question Count, Format (QCU / QCM / Mix), and a crisp Start button.
 */
export const QuickLessonQuizSheet: React.FC<QuickLessonQuizSheetProps> = ({
  open,
  lesson,
  modules,
  questions,
  seenCounts,
  uid = 'anon',
  onClose,
  onLaunch,
}) => {
  const { t } = useLanguage();
  const [format, setFormat] = useState<FormatChoice>('Mixte');
  const [count, setCount] = useState<number>(10);

  useBackHandler(open, 'quick_lesson_quiz', onClose);

  const lessonQuestionsAll = useMemo(() => {
    if (!lesson) return [];
    return questions.filter(
      (q) => q.lessonId === lesson.id && q.options.length >= 2 && q.correctIndices.length >= 1
    );
  }, [questions, lesson]);

  const availableQuestions = useMemo(() => {
    if (format === 'Mixte') return lessonQuestionsAll;
    return lessonQuestionsAll.filter((q) => q.questionType === format);
  }, [lessonQuestionsAll, format]);

  useEffect(() => {
    if (!open || !lesson) return;
    const saved = readExercisePrefs(uid);
    const hasSavedFmt =
      saved.format === 'Mixte' ||
      lessonQuestionsAll.some((q) => q.questionType === saved.format);
    const nextFmt: FormatChoice = hasSavedFmt ? saved.format : 'Mixte';
    setFormat(nextFmt);

    const pool =
      nextFmt === 'Mixte'
        ? lessonQuestionsAll.length
        : lessonQuestionsAll.filter((q) => q.questionType === nextFmt).length;
    setCount(pool > 0 ? Math.min(Math.max(1, saved.count || 10), pool) : 0);
  }, [open, lesson, uid, lessonQuestionsAll]);

  useEffect(() => {
    if (!open) return;
    if (availableQuestions.length === 0) {
      setCount(0);
    } else if (count < 1 || count > availableQuestions.length) {
      setCount(Math.min(10, availableQuestions.length));
    }
  }, [open, availableQuestions.length, count]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !lesson || typeof document === 'undefined') return null;

  const maxAvailable = availableQuestions.length;
  const presets = [5, 10, 15, 20].filter((n) => n < maxAvailable);

  const handleStart = () => {
    if (maxAvailable === 0 || count < 1) return;
    const finalCount = Math.min(count, maxAvailable);
    const mod = modules.find((m) => m.id === lesson.moduleId) || null;
    saveExercisePrefs(uid, { count: finalCount, format });
    onClose();
    onLaunch({
      id: `quick_${lesson.id}_${Date.now()}`,
      title: lesson.title,
      subtitle: `${format === 'Mixte' ? t.formatMix : format} · ${finalCount} Q`,
      moduleId: mod?.id || lesson.moduleId,
      lessonId: lesson.id,
      source: 'bank',
      isMockExam: false,
      questions: prioritizeQuestions(availableQuestions, seenCounts || {}, finalCount),
      startedAtMs: Date.now(),
    });
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex items-end justify-center p-3 sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`${t.exercises} — ${lesson.title}`}
    >
      {/* Translucent backdrop */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="absolute inset-0 bg-[#04140B]/48 backdrop-blur-[6px] mc-backdrop-in"
      />

      {/* Compact Liquid Glass Surface */}
      <div className="liquid-glass-modal relative z-10 w-full max-w-[420px] rounded-[28px] p-5 text-[var(--ink)] mc-sheet-spring">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-bold leading-snug text-[var(--ink)]">
              {lesson.title}
            </h2>
            <p className="mt-0.5 text-xs font-medium text-[var(--muted)] tabular-nums">
              {t.availableCount(maxAvailable)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/[0.06] text-[var(--ink)] transition hover:bg-black/[0.1] active:scale-90 dark:bg-white/10 dark:hover:bg-white/16"
          >
            <X className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </div>

        {lessonQuestionsAll.length === 0 ? (
          <p className="mt-5 rounded-[16px] bg-[var(--mistake-soft)] px-4 py-3 text-center text-sm font-medium text-[var(--mistake)]">
            {t.noQuestionsForLesson}
          </p>
        ) : (
          <div className="mt-5 space-y-4">
            {/* Count Selector */}
            <div>
              <span className="mb-2 block text-xs font-semibold text-[var(--muted)]">
                {t.questionCount}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCount((c) => Math.max(1, c - 1))}
                  disabled={count <= 1 || maxAvailable === 0}
                  aria-label="-"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-black/[0.05] text-[var(--ink)] transition active:scale-90 disabled:opacity-35 dark:bg-white/10"
                >
                  <Minus className="h-4 w-4" strokeWidth={2.2} />
                </button>
                <div className="flex h-11 min-w-[56px] items-center justify-center rounded-[14px] bg-black/[0.04] px-3 font-mono-num text-lg font-bold text-[var(--ink)] tabular-nums dark:bg-white/8">
                  {count}
                </div>
                <button
                  type="button"
                  onClick={() => setCount((c) => Math.min(maxAvailable, c + 1))}
                  disabled={count >= maxAvailable}
                  aria-label="+"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-black/[0.05] text-[var(--ink)] transition active:scale-90 disabled:opacity-35 dark:bg-white/10"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.2} />
                </button>
                <div className="flex flex-1 items-center justify-end gap-1.5 overflow-x-auto">
                  {presets.slice(0, 2).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCount(n)}
                      className={`h-10 min-w-[40px] rounded-[12px] px-2.5 font-mono-num text-xs font-bold tabular-nums transition active:scale-95 ${
                        count === n
                          ? 'bg-[var(--primary)] text-white dark:text-[#06160E]'
                          : 'bg-black/[0.05] text-[var(--ink)] dark:bg-white/10'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                  {maxAvailable > 0 && (
                    <button
                      type="button"
                      onClick={() => setCount(maxAvailable)}
                      className={`h-10 rounded-[12px] px-2.5 font-mono-num text-xs font-bold tabular-nums transition active:scale-95 ${
                        count === maxAvailable
                          ? 'bg-[var(--primary)] text-white dark:text-[#06160E]'
                          : 'bg-black/[0.05] text-[var(--primary)] dark:bg-white/10'
                      }`}
                    >
                      Max
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Format + Start Row */}
            <div className="flex items-end gap-2.5">
              <div className="min-w-0 flex-1">
                <span className="mb-2 block text-xs font-semibold text-[var(--muted)]">
                  {t.questionFormat}
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-[15px] bg-black/[0.05] p-1 dark:bg-white/10">
                  {(['QCU', 'QCM', 'Mixte'] as FormatChoice[]).map((opt) => {
                    const active = format === opt;
                    const optPool =
                      opt === 'Mixte'
                        ? lessonQuestionsAll.length
                        : lessonQuestionsAll.filter((q) => q.questionType === opt).length;
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={optPool === 0}
                        onClick={() => setFormat(opt)}
                        className={`min-h-[42px] rounded-[11px] px-1 text-xs font-bold transition active:scale-95 disabled:opacity-35 whitespace-nowrap ${
                          active
                            ? 'bg-white text-[var(--ink)] shadow-sm dark:bg-[#0D2619] dark:text-[#ECFDF3]'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {opt === 'Mixte' ? t.formatMix : opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={handleStart}
                disabled={maxAvailable === 0 || count < 1}
                className="inline-flex h-[50px] shrink-0 items-center justify-center gap-1.5 rounded-[15px] bg-gradient-to-br from-[#15803D] to-[#0B4D25] px-5 text-sm font-bold text-white shadow-[0_10px_24px_rgba(21,128,61,0.30)] transition hover:opacity-95 active:scale-[0.94] disabled:opacity-40 whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" strokeWidth={1.8} />
                <span>{t.start}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
