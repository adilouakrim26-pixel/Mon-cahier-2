import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Minus, Play, Plus, Sparkles, X } from 'lucide-react';
import type {
  ActiveQuizSession,
  CourseModule,
  Lesson,
  Question,
  SharedQuizRecord,
} from '../types';
import { lessonMatchesModule } from '../lib/firestoreData';
import {
  buildSmartLessonDisplayMap,
  formatLessonDisplayTitle,
  sortLessonsIntelligently,
} from '../lib/moduleMeta';
import {
  readExercisePrefs,
  saveExercisePrefs,
  selectSmartQuestions,
} from '../lib/studentState';
import { makeSharedQuizId } from '../lib/sharedQuizzes';
import { useBackHandler } from '../hooks/useBackHandler';

interface QuizBuilderSheetProps {
  open: boolean;
  onClose: () => void;
  uid?: string;
  creatorName?: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  seenCounts?: Record<string, number>;
  masteredIds?: Set<string>;
  wrongIds?: Set<string>;
  initialLessonId?: string;
  initialModuleId?: string;
  onSharedQuizCreated?: (record: SharedQuizRecord) => void;
  onLaunch: (session: ActiveQuizSession) => void;
}

type FormatChoice = 'QCU' | 'QCM' | 'Mixte';

/**
 * Compact, elevated Liquid Glass sheet for creating an Examen Module (multi-lesson)
 * or a single-lesson quiz without covering the entire screen.
 * - Multi-lesson selection via smooth compact scrollable chips/rows.
 * - No "Max" button; displays quiet `/ unseen` count with warm repeat encouragement.
 * - Smart question priority: new -> wrong/IDK -> already-correct LAST.
 * - Emits a shared quiz record so classmates can practice the exact same Examen Module.
 */
export const QuizBuilderSheet: React.FC<QuizBuilderSheetProps> = ({
  open,
  onClose,
  uid = 'anon',
  creatorName = 'Étudiant',
  modules,
  lessons,
  questions,
  seenCounts,
  masteredIds,
  wrongIds,
  initialLessonId,
  initialModuleId,
  onSharedQuizCreated,
  onLaunch,
}) => {
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([]);
  const [count, setCount] = useState<number>(20);
  const [format, setFormat] = useState<FormatChoice>('Mixte');

  useBackHandler(open, 'quiz_builder_sheet', onClose);

  const activeModule = useMemo(() => {
    if (initialModuleId && initialModuleId !== 'all') {
      return modules.find((m) => m.id === initialModuleId) || null;
    }
    if (initialLessonId) {
      const l = lessons.find((x) => x.id === initialLessonId);
      if (l) return modules.find((m) => m.id === l.moduleId) || null;
    }
    return modules[0] || null;
  }, [initialModuleId, initialLessonId, modules, lessons]);

  const moduleLessons = useMemo(() => {
    const raw = !activeModule
      ? lessons
      : lessons.filter(
          (l) => l.moduleId === activeModule.id || lessonMatchesModule(l, activeModule)
        );
    return sortLessonsIntelligently(raw, activeModule);
  }, [activeModule, lessons]);

  const moduleSmartMap = useMemo(
    () => buildSmartLessonDisplayMap(moduleLessons, activeModule),
    [moduleLessons, activeModule]
  );

  const validQuestions = useMemo(
    () => questions.filter((q) => q.options.length >= 2 && q.correctIndices.length >= 1),
    [questions]
  );

  const lessonQCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of validQuestions) {
      if (!q.lessonId) continue;
      if (format !== 'Mixte' && q.questionType !== format) continue;
      map.set(q.lessonId, (map.get(q.lessonId) || 0) + 1);
    }
    return map;
  }, [validQuestions, format]);

  const selectableLessonIds = useMemo(
    () =>
      moduleLessons
        .filter((l) => (lessonQCounts.get(l.id) || 0) > 0)
        .map((l) => l.id),
    [moduleLessons, lessonQCounts]
  );

  useEffect(() => {
    if (!open) return;
    const saved = readExercisePrefs(uid);
    setFormat(saved.format);

    if (initialLessonId) {
      setSelectedLessonIds([initialLessonId]);
    } else {
      const allInModule = moduleLessons
        .filter((l) =>
          validQuestions.some(
            (q) => q.lessonId === l.id
          )
        )
        .map((l) => l.id);
      setSelectedLessonIds(allInModule);
    }
    setCount(Math.max(5, saved.count || 20));
  }, [open, uid, initialLessonId, moduleLessons, validQuestions]);

  const selectedSet = useMemo(() => new Set(selectedLessonIds), [selectedLessonIds]);

  const availableQuestions = useMemo(() => {
    return validQuestions.filter((q) => {
      if (selectedSet.size > 0) {
        if (!q.lessonId || !selectedSet.has(q.lessonId)) return false;
      } else {
        return false;
      }
      if (format !== 'Mixte' && q.questionType !== format) return false;
      return true;
    });
  }, [validQuestions, selectedSet, format]);

  const unseenCount = useMemo(() => {
    const map = seenCounts || {};
    return availableQuestions.filter((q) => !map[q.id]).length;
  }, [availableQuestions, seenCounts]);

  useEffect(() => {
    if (!open) return;
    if (availableQuestions.length === 0) {
      setCount(0);
    } else if (count < 1 || count > availableQuestions.length) {
      const cap = unseenCount > 0 ? unseenCount : availableQuestions.length;
      setCount(Math.min(20, cap));
    }
  }, [open, availableQuestions.length, unseenCount, count]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const maxAvailable = availableQuestions.length;
  const presets = [10, 15, 20, 30].filter((n) => n <= maxAvailable);
  const exceedsUnseen = maxAvailable > 0 && count > unseenCount;
  const allSelected =
    selectableLessonIds.length > 0 &&
    selectableLessonIds.every((id) => selectedSet.has(id));

  const toggleLesson = (lessonId: string) => {
    setSelectedLessonIds((prev) =>
      prev.includes(lessonId) ? prev.filter((id) => id !== lessonId) : [...prev, lessonId]
    );
  };

  const handleStart = () => {
    if (maxAvailable === 0 || count < 1 || selectedLessonIds.length === 0) return;
    const finalCount = Math.min(count, maxAvailable);
    const smart = selectSmartQuestions(
      availableQuestions,
      seenCounts || {},
      masteredIds || new Set<string>(),
      wrongIds || new Set<string>(),
      finalCount
    );
    saveExercisePrefs(uid, { count: finalCount, format });

    const isSingleLesson = selectedLessonIds.length === 1;
    const sharedId = makeSharedQuizId(uid);
    const record: SharedQuizRecord = {
      id: sharedId,
      scope: isSingleLesson ? 'lesson' : 'module_exam',
      moduleId: activeModule?.id || 'general',
      lessonId: isSingleLesson ? selectedLessonIds[0] : undefined,
      lessonIds: selectedLessonIds,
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

    const title = isSingleLesson
      ? moduleSmartMap.get(selectedLessonIds[0])?.displayTitle ||
        formatLessonDisplayTitle(
          lessons.find((l) => l.id === selectedLessonIds[0])?.title || 'Série',
          activeModule
        )
      : `Examen · ${activeModule?.shortTitle || activeModule?.title || 'Module'}`;

    onClose();
    onLaunch({
      id: `exam_mod_${Date.now()}`,
      sharedQuizId: sharedId,
      title,
      subtitle: `${format} · ${smart.questions.length} Q`,
      moduleId: activeModule?.id,
      lessonId: isSingleLesson ? selectedLessonIds[0] : undefined,
      lessonIds: selectedLessonIds,
      source: 'bank',
      isMockExam: false,
      isModuleExam: !isSingleLesson,
      questions: smart.questions,
      startedAtMs: Date.now(),
    });
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center px-4 pb-8 pt-6 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Créer un Examen Module"
    >
      {/* Translucent backdrop */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="absolute inset-0 bg-[#04140B]/50 backdrop-blur-[6px] mc-backdrop-in"
      />

      {/* Compact Liquid Glass Modal (does NOT cover full screen) */}
      <div className="liquid-glass-modal relative z-10 flex max-h-[82dvh] w-full max-w-[430px] flex-col rounded-[28px] p-5 text-[var(--ink)] shadow-[0_28px_64px_-16px_rgba(4,20,11,0.45)] mc-sheet-spring">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-[17px] font-bold leading-snug text-[var(--ink)]">
              Examen · {activeModule?.shortTitle || activeModule?.title || 'Module'}
            </h2>
            <p className="mt-0.5 text-[12px] font-medium text-[var(--primary)] tabular-nums">
              {selectedLessonIds.length} cours ·{' '}
              {unseenCount > 0
                ? `${unseenCount} nouvelles questions`
                : 'Tout exploré — mode révision'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/[0.06] text-[var(--ink)] transition hover:bg-black/[0.1] active:scale-90 dark:bg-white/10"
          >
            <X className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </div>

        {/* Scrollable Inner Controls */}
        <div className="mt-4 space-y-4 overflow-y-auto overscroll-contain pr-0.5">
          {/* Compact Multi-Lesson Chooser */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[var(--muted)]">
                Cours inclus
              </span>
              <button
                type="button"
                onClick={() =>
                  setSelectedLessonIds(allSelected ? [] : selectableLessonIds)
                }
                className="text-[12px] font-bold text-[var(--primary)] hover:underline"
              >
                {allSelected ? 'Aucun' : 'Tout sélectionner'}
              </button>
            </div>

            <div className="max-h-[176px] space-y-1.5 overflow-y-auto overscroll-contain rounded-[16px] bg-black/[0.035] p-2 dark:bg-white/[0.06]">
              {moduleLessons.length === 0 ? (
                <p className="px-2 py-3 text-center text-xs text-[var(--muted)]">
                  Aucun cours dans ce module.
                </p>
              ) : (
                moduleLessons.map((lesson) => {
                  const qCount = lessonQCounts.get(lesson.id) || 0;
                  const disabled = qCount === 0;
                  const checked = selectedSet.has(lesson.id) && !disabled;

                  return (
                    <button
                      key={lesson.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleLesson(lesson.id)}
                      className={`flex min-h-[42px] w-full items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-start transition active:scale-[0.99] disabled:opacity-40 ${
                        checked
                          ? 'bg-white shadow-xs dark:bg-[#162920]'
                          : 'hover:bg-white/50 dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border-2 transition-colors ${
                          checked
                            ? 'border-[var(--primary)] bg-[var(--primary)] text-white dark:text-[#081A10]'
                            : 'border-[var(--outline)]'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--ink)]">
                        {moduleSmartMap.get(lesson.id)?.displayTitle ||
                          formatLessonDisplayTitle(lesson.title, activeModule)}
                      </span>
                      <span className="shrink-0 font-mono-num text-[11px] font-semibold text-[var(--muted)] tabular-nums">
                        {qCount}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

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
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-white text-[var(--ink)] shadow-sm transition active:scale-90 disabled:opacity-35 dark:bg-[#162920]"
              >
                <Minus className="h-4.5 w-4.5" strokeWidth={2.2} />
              </button>

              <div
                dir="ltr"
                className="flex flex-1 items-baseline justify-center gap-1.5 font-mono-num tabular-nums"
              >
                <span className="text-[26px] font-extrabold leading-none text-[var(--ink)]">
                  {count}
                </span>
                <span className="text-[14px] font-semibold text-[var(--subtle)]">
                  / {unseenCount}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setCount((c) => Math.min(maxAvailable, c + 1))}
                disabled={count >= maxAvailable}
                aria-label="Plus"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-white text-[var(--ink)] shadow-sm transition active:scale-90 disabled:opacity-35 dark:bg-[#162920]"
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
                      className={`flex h-9 flex-1 items-center justify-center rounded-[12px] font-mono-num text-[12.5px] font-bold tabular-nums transition active:scale-95 ${
                        active
                          ? 'bg-[var(--primary)] text-white shadow-sm dark:text-[#081A10]'
                          : beyondUnseen
                          ? 'border border-dashed border-[var(--primary)]/35 bg-[var(--primary-soft)]/50 text-[var(--primary)]'
                          : 'bg-black/[0.05] text-[var(--ink)] dark:bg-white/10'
                      }`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            )}

            {exceedsUnseen && (
              <div className="flex items-start gap-2 rounded-[14px] border border-[var(--primary)]/20 bg-[var(--primary-soft)]/85 px-3 py-2 text-[12px] font-medium leading-snug text-[var(--primary)]">
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                <span>
                  Beau parcours ! Des questions déjà vues (priorité aux erreurs) reviendront pour compléter.
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer: Format + Démarrer */}
        <div className="mt-4 flex shrink-0 items-end gap-2.5 pt-1">
          <div className="min-w-0 flex-1">
            <span className="mb-1.5 block text-[12px] font-semibold text-[var(--muted)]">
              Format
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-[15px] bg-black/[0.05] p-1 dark:bg-white/10">
              {(['QCU', 'QCM', 'Mixte'] as FormatChoice[]).map((opt) => {
                const active = format === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setFormat(opt)}
                    className={`min-h-[42px] rounded-[11px] px-1 text-xs font-bold transition active:scale-95 whitespace-nowrap ${
                      active
                        ? 'bg-white text-[var(--ink)] shadow-sm dark:bg-[#162920] dark:text-[#ECFDF3]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={handleStart}
            disabled={maxAvailable === 0 || count < 1 || selectedLessonIds.length === 0}
            className="inline-flex h-[50px] shrink-0 items-center justify-center gap-1.5 rounded-[15px] bg-gradient-to-br from-[#15803D] to-[#0B4D25] px-5 text-sm font-bold text-white shadow-[0_10px_24px_rgba(21,128,61,0.30)] transition active:scale-[0.94] disabled:opacity-40 whitespace-nowrap"
          >
            <Play className="h-4 w-4 fill-current" strokeWidth={1.8} />
            <span>Démarrer</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
