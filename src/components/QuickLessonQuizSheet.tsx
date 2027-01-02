import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Play, Plus, Sparkles, X } from 'lucide-react';
import type {
  ActiveQuizSession,
  CourseModule,
  Lesson,
  Question,
  SharedQuizRecord,
} from '../types';
import {
  readExercisePrefs,
  saveExercisePrefs,
  selectSmartQuestions,
} from '../lib/studentState';
import { makeSharedQuizId } from '../lib/sharedQuizzes';
import { formatLessonDisplayTitle } from '../lib/moduleMeta';
import { useLanguage } from '../hooks/useLanguage';
import { useBackHandler } from '../hooks/useBackHandler';

interface QuickLessonQuizSheetProps {
  open: boolean;
  lesson: Lesson | null;
  modules: CourseModule[];
  questions: Question[];
  seenCounts?: Record<string, number>;
  masteredIds?: Set<string>;
  wrongIds?: Set<string>;
  creatorName?: string;
  uid?: string;
  onClose: () => void;
  onSharedQuizCreated?: (record: SharedQuizRecord) => void;
  onLaunch: (session: ActiveQuizSession) => void;
}

type FormatChoice = 'QCU' | 'QCM' | 'Mixte';

/**
 * Compact, elevated Liquid Glass sheet for creating a single-lesson series.
 * - Thumb-friendly on iPhone/Android (centered translucent card).
 * - Shows ONLY: Count (with quiet `/ fresh` slash — NO Max button), Format (QCU/QCM/Mixte), and Démarrer.
 * - Uses smart sampling: new questions -> wrong/IDK -> already-correct LAST.
 * - Automatically shares the created series into peer history (creator displayName only, no email).
 */
export const QuickLessonQuizSheet: React.FC<QuickLessonQuizSheetProps> = ({
  open,
  lesson,
  modules,
  questions,
  seenCounts,
  masteredIds,
  wrongIds,
  creatorName = 'Étudiant',
  uid = 'anon',
  onClose,
  onSharedQuizCreated,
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

  const freshCount = useMemo(() => {
    const map = seenCounts || {};
    const mIds = masteredIds || new Set<string>();
    const wIds = wrongIds || new Set<string>();
    return availableQuestions.filter((q) => !map[q.id] || wIds.has(q.id) || !mIds.has(q.id)).length;
  }, [availableQuestions, seenCounts, masteredIds, wrongIds]);

  const unseenCount = useMemo(() => {
    const map = seenCounts || {};
    return availableQuestions.filter((q) => !map[q.id]).length;
  }, [availableQuestions, seenCounts]);

  const displayCap = unseenCount > 0 ? unseenCount : freshCount;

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
        ? lessonQuestionsAll
        : lessonQuestionsAll.filter((q) => q.questionType === nextFmt);
    const poolUnseen = pool.filter((q) => !(seenCounts || {})[q.id]).length;
    const smartCap = poolUnseen > 0 ? poolUnseen : pool.length;
    const preferred = Math.max(1, saved.count || 10);
    setCount(pool.length > 0 ? Math.min(preferred, smartCap) : 0);
  }, [open, lesson, uid, lessonQuestionsAll, seenCounts]);

  useEffect(() => {
    if (!open) return;
    if (availableQuestions.length === 0) {
      setCount(0);
    } else if (count < 1 || count > availableQuestions.length) {
      const cap = displayCap > 0 ? displayCap : availableQuestions.length;
      setCount(Math.min(10, cap));
    }
  }, [open, availableQuestions.length, displayCap, count]);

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
  const parentMod = modules.find((m) => m.id === lesson.moduleId) || null;
  const displayTitle = lesson.manualTitle
    ? lesson.title
    : formatLessonDisplayTitle(lesson.title, parentMod);
  const presets = [5, 10, 15, 20].filter((n) => n <= maxAvailable);
  const exceedsFresh = maxAvailable > 0 && count > unseenCount;

  const handleStart = () => {
    if (maxAvailable === 0 || count < 1) return;
    const finalCount = Math.min(count, maxAvailable);
    const mod = modules.find((m) => m.id === lesson.moduleId) || null;
    const smart = selectSmartQuestions(
      availableQuestions,
      seenCounts || {},
      masteredIds || new Set<string>(),
      wrongIds || new Set<string>(),
      finalCount
    );
    saveExercisePrefs(uid, { count: finalCount, format });

    const sharedId = makeSharedQuizId(uid);
    const record: SharedQuizRecord = {
      id: sharedId,
      scope: 'lesson',
      moduleId: mod?.id || lesson.moduleId,
      lessonId: lesson.id,
      lessonIds: [lesson.id],
      format,
      questionIds: smart.questions.map((q) => q.id),
      questionCount: smart.questions.length,
      creatorUid: uid,
      creatorName: (creatorName || 'Étudiant').trim().slice(0, 48) || 'Étudiant',
      createdAt: Date.now(),
      visibility: 'public',
    };
    if (smart.questions.length > 0 && uid !== 'anon') {
      onSharedQuizCreated?.(record);
    }

    onClose();
    onLaunch({
      id: `shared_${sharedId}`,
      sharedQuizId: sharedId,
      title: displayTitle,
      subtitle: `${format === 'Mixte' ? t.formatMix : format} · ${smart.questions.length} Q`,
      moduleId: mod?.id || lesson.moduleId,
      lessonId: lesson.id,
      lessonIds: [lesson.id],
      source: 'bank',
      isMockExam: false,
      isModuleExam: false,
      questions: smart.questions,
      startedAtMs: Date.now(),
    });
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center px-4 pb-10 pt-6 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${t.exercises} — ${displayTitle}`}
    >
      {/* Translucent backdrop */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="absolute inset-0 bg-[#04140B]/50 backdrop-blur-[6px] mc-backdrop-in"
      />

      {/* Elevated, Organized Liquid Glass Card */}
      <div className="liquid-glass-modal relative z-10 w-full max-w-[410px] rounded-[28px] p-5 text-[var(--ink)] shadow-[0_28px_64px_-16px_rgba(4,20,11,0.45)] mc-sheet-spring">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-[17px] font-bold leading-snug text-[var(--ink)]">
              {displayTitle}
            </h2>
            <p className="mt-0.5 text-[12px] font-medium text-[var(--primary)] tabular-nums">
              {unseenCount > 0
                ? `${unseenCount} nouvelle${unseenCount > 1 ? 's' : ''} question${unseenCount > 1 ? 's' : ''} à découvrir`
                : 'Bravo, tu as déjà exploré tout ce cours !'}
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
            {/* Count Selector with quiet `/ unseen` slash (NO Max button) */}
            <div className="space-y-2.5">
              <span className="block text-[12px] font-semibold text-[var(--muted)]">
                Nombre de questions
              </span>

              <div className="flex items-center justify-between gap-3 rounded-[18px] bg-black/[0.04] p-2 dark:bg-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setCount((c) => Math.max(1, c - 1))}
                  disabled={count <= 1 || maxAvailable === 0}
                  aria-label="Moins"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-white text-[var(--ink)] shadow-sm transition active:scale-90 disabled:opacity-35 dark:bg-[#162920]"
                >
                  <Minus className="h-4.5 w-4.5" strokeWidth={2.2} />
                </button>

                <div
                  dir="ltr"
                  className="flex flex-1 items-baseline justify-center gap-1.5 font-mono-num tabular-nums"
                >
                  <span className="text-[28px] font-extrabold leading-none text-[var(--ink)]">
                    {count}
                  </span>
                  <span className="text-[15px] font-semibold text-[var(--subtle)]">
                    / {unseenCount}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setCount((c) => Math.min(maxAvailable, c + 1))}
                  disabled={count >= maxAvailable}
                  aria-label="Plus"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-white text-[var(--ink)] shadow-sm transition active:scale-90 disabled:opacity-35 dark:bg-[#162920]"
                >
                  <Plus className="h-4.5 w-4.5" strokeWidth={2.2} />
                </button>
              </div>

              {presets.length > 0 && (
                <div className="flex items-center gap-2">
                  {presets.map((n) => {
                    const active = count === n;
                    const beyondUnseen = n > unseenCount;
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCount(n)}
                        className={`flex h-10 flex-1 items-center justify-center rounded-[13px] font-mono-num text-[13px] font-bold tabular-nums transition active:scale-95 ${
                          active
                            ? 'bg-[var(--primary)] text-white shadow-sm dark:text-[#081A10]'
                            : beyondUnseen
                            ? 'border border-dashed border-[var(--primary)]/35 bg-[var(--primary-soft)]/50 text-[var(--primary)]'
                            : 'bg-black/[0.05] text-[var(--ink)] hover:bg-black/[0.08] dark:bg-white/10'
                        }`}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
              )}

              {exceedsFresh && (
                <div className="flex items-start gap-2 rounded-[14px] border border-[var(--primary)]/20 bg-[var(--primary-soft)]/85 px-3 py-2 text-[12px] font-medium leading-snug text-[var(--primary)]">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                  <span>
                    Beau travail ! Quelques questions déjà vues (surtout tes erreurs) reviendront pour consolider.
                  </span>
                </div>
              )}
            </div>

            {/* Format + Démarrer Row */}
            <div className="flex items-end gap-2.5 pt-0.5">
              <div className="min-w-0 flex-1">
                <span className="mb-1.5 block text-[12px] font-semibold text-[var(--muted)]">
                  Format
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
                        className={`min-h-[44px] rounded-[11px] px-1 text-xs font-bold transition active:scale-95 disabled:opacity-35 whitespace-nowrap ${
                          active
                            ? 'bg-white text-[var(--ink)] shadow-sm dark:bg-[#162920] dark:text-[#ECFDF3]'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {opt === 'Mixte' ? 'Mixte' : opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={handleStart}
                disabled={maxAvailable === 0 || count < 1}
                className="inline-flex h-[52px] shrink-0 items-center justify-center gap-1.5 rounded-[15px] bg-gradient-to-br from-[#15803D] to-[#0B4D25] px-5 text-sm font-bold text-white shadow-[0_10px_24px_rgba(21,128,61,0.30)] transition hover:opacity-95 active:scale-[0.94] disabled:opacity-40 whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" strokeWidth={1.8} />
                <span>Démarrer</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
