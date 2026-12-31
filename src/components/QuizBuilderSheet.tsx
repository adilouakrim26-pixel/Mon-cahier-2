import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { ActiveQuizSession, CourseModule, Lesson, Question } from '../types';
import { shuffleArray } from '../lib/sanitize';
import { GlassSheet } from './GlassSheet';

interface QuizBuilderSheetProps {
  open: boolean;
  onClose: () => void;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  initialLessonId?: string;
  initialModuleId?: string;
  onLaunch: (session: ActiveQuizSession) => void;
}

type FormatChoice = 'QCU' | 'QCM' | 'Mixte';

export const QuizBuilderSheet: React.FC<QuizBuilderSheetProps> = ({
  open,
  onClose,
  modules,
  lessons,
  questions,
  initialLessonId,
  initialModuleId,
  onLaunch,
}) => {
  const [selectedLessonId, setSelectedLessonId] = useState<string>('all');
  const [countRaw, setCountRaw] = useState<string>('20');
  const [format, setFormat] = useState<FormatChoice>('Mixte');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Sync initial lesson/module when sheet opens; ALWAYS reset count to 20
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setCountRaw('20');
    setFormat('Mixte');
    if (initialLessonId && lessons.some((l) => l.id === initialLessonId)) {
      setSelectedLessonId(initialLessonId);
    } else if (initialModuleId && initialModuleId !== 'all') {
      const firstLesson = lessons.find((l) => l.moduleId === initialModuleId);
      setSelectedLessonId(firstLesson ? firstLesson.id : 'all');
    } else {
      setSelectedLessonId('all');
    }
  }, [open, initialLessonId, initialModuleId, lessons]);

  const lessonsByModule = useMemo(() => {
    const groups: { mod: CourseModule; items: Lesson[] }[] = [];
    for (const mod of modules) {
      const items = lessons.filter((l) => l.moduleId === mod.id);
      if (items.length > 0) groups.push({ mod, items });
    }
    const orphanLessons = lessons.filter((l) => !modules.some((m) => m.id === l.moduleId));
    if (orphanLessons.length > 0) {
      groups.push({
        mod: {
          id: '__other__',
          code: 'IPS1',
          title: 'Autres leçons',
          keywords: [],
          sortOrder: 9999,
        },
        items: orphanLessons,
      });
    }
    return groups;
  }, [modules, lessons]);

  const availableQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (selectedLessonId !== 'all' && q.lessonId !== selectedLessonId) return false;
      if (format !== 'Mixte' && q.questionType !== format) return false;
      return q.options.length >= 2 && q.correctIndices.length >= 1;
    });
  }, [questions, selectedLessonId, format]);

  const parsedCount = useMemo(() => {
    const n = Number.parseInt(countRaw.trim(), 10);
    return Number.isNaN(n) ? 0 : n;
  }, [countRaw]);

  const handleStep = (delta: number) => {
    setErrorMsg(null);
    const current = parsedCount > 0 ? parsedCount : 20;
    const next = Math.max(1, current + delta);
    setCountRaw(String(next));
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/[^\d]/g, '');
    setCountRaw(digitsOnly);
    setErrorMsg(null);
  };

  const handleInputFocus = () => {
    // Wait briefly for mobile keyboard animation then keep input centered & visible
    window.setTimeout(() => {
      inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 280);
  };

  const handleGenerate = () => {
    setErrorMsg(null);

    const requested = Number.parseInt(countRaw.trim(), 10);
    if (!requested || requested < 1) {
      setErrorMsg('Veuillez saisir un nombre de questions valide (minimum 1).');
      return;
    }

    if (availableQuestions.length === 0) {
      setErrorMsg(
        format === 'Mixte'
          ? 'Aucune question disponible pour cette leçon. Choisissez une autre leçon.'
          : `Aucune question ${format} disponible pour cette leçon. Essayez le format Mixte.`
      );
      return;
    }

    if (requested > availableQuestions.length) {
      setErrorMsg(
        `Vous avez choisi un nombre trop grand (${requested}). Veuillez réduire : ${availableQuestions.length} question${
          availableQuestions.length > 1 ? 's' : ''
        } disponible${availableQuestions.length > 1 ? 's' : ''}.`
      );
      return;
    }

    const chosenLesson = lessons.find((l) => l.id === selectedLessonId);
    const chosenModule = chosenLesson
      ? modules.find((m) => m.id === chosenLesson.moduleId)
      : undefined;

    onClose();
    onLaunch({
      id: `bank_${chosenLesson?.id || 'all'}_${Date.now()}`,
      title: chosenLesson ? chosenLesson.title : 'Entraînement global',
      subtitle: `${format} · ${requested} question${requested > 1 ? 's' : ''}`,
      moduleId: chosenModule?.id,
      lessonId: chosenLesson?.id,
      source: 'bank',
      isMockExam: false,
      questions: shuffleArray(availableQuestions).slice(0, requested),
      startedAtMs: Date.now(),
    });
  };

  return (
    <GlassSheet
      open={open}
      onClose={onClose}
      title="Configurer l’exercice"
      subtitle="Choisissez la leçon, le nombre et le format."
      maxWidthClass="max-w-[420px]"
      footer={
        <button
          type="button"
          onClick={handleGenerate}
          className="flex min-h-[54px] w-full items-center justify-center rounded-2xl bg-[var(--primary)] px-6 text-[15px] font-bold text-[var(--on-primary)] shadow-md transition active:scale-[0.985] hover:opacity-93"
        >
          Lancer les questions
        </button>
      }
    >
      <div className="space-y-4 pt-1 pb-2">
        {/* 1. Choisir la leçon */}
        <div className="liquid-group rounded-2xl p-3.5">
          <label
            htmlFor="qb-lesson-select"
            className="mb-2 block text-xs font-semibold text-[var(--subtle)]"
          >
            Leçon
          </label>
          <select
            id="qb-lesson-select"
            value={selectedLessonId}
            onChange={(e) => {
              setSelectedLessonId(e.target.value);
              setErrorMsg(null);
            }}
            className="min-h-[48px] w-full rounded-xl border border-[var(--outline)]/70 bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] outline-none transition focus:border-[var(--primary)]"
          >
            <option value="all">Toutes les leçons</option>
            {lessonsByModule.map(({ mod, items }) => (
              <optgroup key={mod.id} label={`${mod.code} — ${mod.shortTitle || mod.title}`}>
                {items.map((lesson) => (
                  <option key={lesson.id} value={lesson.id}>
                    {lesson.title}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        {/* 2. Nombre de questions (défaut 20, - / + carrés, saisie clavier libre, sans limite haute) */}
        <div className="liquid-group rounded-2xl p-3.5">
          <label
            htmlFor="qb-count-input"
            className="mb-2 block text-xs font-semibold text-[var(--subtle)]"
          >
            Nombre de questions
          </label>

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => handleStep(-1)}
              aria-label="Diminuer le nombre de questions"
              className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-xl border border-[var(--outline)]/70 bg-[var(--surface)] text-[var(--ink)] shadow-sm transition active:scale-95 hover:border-[var(--primary)]"
            >
              <Minus className="h-5 w-5" />
            </button>

            <input
              ref={inputRef}
              id="qb-count-input"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={countRaw}
              onChange={handleInputChange}
              onFocus={handleInputFocus}
              placeholder="20"
              aria-label="Nombre de questions"
              className="h-[50px] min-w-0 flex-1 rounded-xl border border-[var(--outline)]/70 bg-[var(--surface)] text-center font-mono-num text-xl font-bold text-[var(--ink)] tabular-nums outline-none transition focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20"
            />

            <button
              type="button"
              onClick={() => handleStep(1)}
              aria-label="Augmenter le nombre de questions"
              className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-xl border border-[var(--outline)]/70 bg-[var(--surface)] text-[var(--ink)] shadow-sm transition active:scale-95 hover:border-[var(--primary)]"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 3. Format des questions : QCU / QCM / Mixte */}
        <div className="liquid-group rounded-2xl p-3.5">
          <span className="mb-2 block text-xs font-semibold text-[var(--subtle)]">
            Format des questions
          </span>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--surface-variant)]/75 p-1">
            {(['QCU', 'QCM', 'Mixte'] as FormatChoice[]).map((opt) => {
              const active = format === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    setFormat(opt);
                    setErrorMsg(null);
                  }}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-lg text-sm font-semibold transition ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                      : 'text-[var(--subtle)] hover:text-[var(--ink)]'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>

        {/* Clear French Validation Error (only shown when exceeding available count or invalid) */}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-2xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium leading-snug text-[var(--danger)]"
          >
            {errorMsg}
          </div>
        )}
      </div>
    </GlassSheet>
  );
};
