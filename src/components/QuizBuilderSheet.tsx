import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { ActiveQuizSession, CourseModule, Lesson, Question } from '../types';
import { lessonMatchesModule } from '../lib/firestoreData';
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
  const [selectedModuleId, setSelectedModuleId] = useState<string>('all');
  const [selectedLessonId, setSelectedLessonId] = useState<string>('all');
  const [countRaw, setCountRaw] = useState<string>('20');
  const [format, setFormat] = useState<FormatChoice>('Mixte');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Sync initial module & lesson cleanly when sheet opens
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setCountRaw('20');
    setFormat('Mixte');

    const initLesson = initialLessonId
      ? lessons.find((l) => l.id === initialLessonId) || null
      : null;

    if (initLesson) {
      setSelectedModuleId(initLesson.moduleId || initialModuleId || 'all');
      setSelectedLessonId(initLesson.id);
    } else if (initialModuleId && initialModuleId !== 'all') {
      setSelectedModuleId(initialModuleId);
      setSelectedLessonId('all');
    } else {
      setSelectedModuleId('all');
      setSelectedLessonId('all');
    }
  }, [open, initialLessonId, initialModuleId, lessons]);

  const selectedModule = useMemo(
    () => (selectedModuleId !== 'all' ? modules.find((m) => m.id === selectedModuleId) || null : null),
    [modules, selectedModuleId]
  );

  // Lessons strictly belonging to the chosen module
  const moduleFilteredLessons = useMemo(() => {
    if (selectedModuleId === 'all') return lessons;
    return lessons.filter(
      (l) =>
        l.moduleId === selectedModuleId ||
        (selectedModule ? lessonMatchesModule(l, selectedModule) : false)
    );
  }, [lessons, selectedModuleId, selectedModule]);

  const moduleLessonIdSet = useMemo(
    () => new Set(moduleFilteredLessons.map((l) => l.id)),
    [moduleFilteredLessons]
  );

  const availableQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (selectedLessonId !== 'all') {
        if (q.lessonId !== selectedLessonId) return false;
      } else if (selectedModuleId !== 'all') {
        const matchesModule =
          q.moduleId === selectedModuleId || (q.lessonId ? moduleLessonIdSet.has(q.lessonId) : false);
        if (!matchesModule) return false;
      }
      if (format !== 'Mixte' && q.questionType !== format) return false;
      return q.options.length >= 2 && q.correctIndices.length >= 1;
    });
  }, [questions, selectedModuleId, selectedLessonId, moduleLessonIdSet, format]);

  const parsedCount = useMemo(() => {
    const n = Number.parseInt(countRaw.trim(), 10);
    return Number.isNaN(n) ? 0 : n;
  }, [countRaw]);

  const exceedsAvailable =
    availableQuestions.length > 0 && parsedCount > availableQuestions.length;

  const handleModuleChange = (nextModId: string) => {
    setSelectedModuleId(nextModId);
    // Automatically reset selected lesson so no cross-module lesson stays active
    setSelectedLessonId('all');
    setErrorMsg(null);
  };

  const handleStep = (delta: number) => {
    setErrorMsg(null);
    const current = parsedCount > 0 ? parsedCount : 1;
    const rawNext = current + delta;

    if (delta > 0 && availableQuestions.length > 0 && rawNext > availableQuestions.length) {
      setCountRaw(String(availableQuestions.length));
      setErrorMsg(
        `Maximum disponible atteint : ${availableQuestions.length} question${
          availableQuestions.length > 1 ? 's' : ''
        }.`
      );
      return;
    }

    const next = Math.max(1, rawNext);
    setCountRaw(String(next));
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/[^\d]/g, '');
    setCountRaw(digitsOnly);
    const num = Number.parseInt(digitsOnly, 10);
    if (availableQuestions.length > 0 && !Number.isNaN(num) && num > availableQuestions.length) {
      setErrorMsg(
        `Nombre supérieur au disponible (${availableQuestions.length} question${
          availableQuestions.length > 1 ? 's' : ''
        } maximum pour cette sélection).`
      );
    } else {
      setErrorMsg(null);
    }
  };

  const handleInputFocus = () => {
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
          ? 'Aucune question disponible pour cette sélection. Choisissez un autre cours.'
          : `Aucune question ${format} disponible ici. Essayez le format Mixte.`
      );
      return;
    }

    if (requested > availableQuestions.length) {
      setErrorMsg(
        `Il n’y a que ${availableQuestions.length} question${
          availableQuestions.length > 1 ? 's' : ''
        } disponible${availableQuestions.length > 1 ? 's' : ''} pour cette sélection.`
      );
      return;
    }

    const chosenLesson =
      selectedLessonId !== 'all'
        ? moduleFilteredLessons.find((l) => l.id === selectedLessonId) || null
        : null;

    const chosenModule =
      selectedModule ||
      (chosenLesson ? modules.find((m) => m.id === chosenLesson.moduleId) || null : null);

    onClose();
    onLaunch({
      id: `bank_${chosenLesson?.id || chosenModule?.id || 'all'}_${Date.now()}`,
      title: chosenLesson
        ? chosenLesson.title
        : chosenModule
        ? chosenModule.title
        : 'Entraînement complet',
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
      title="Entraînement personnalisé"
      subtitle="Choisissez le module, le cours, le nombre et le type de questions."
      maxWidthClass="max-w-[430px]"
      footer={
        <button
          type="button"
          onClick={handleGenerate}
          disabled={availableQuestions.length === 0 || exceedsAvailable || parsedCount < 1}
          className="flex min-h-[54px] w-full items-center justify-center rounded-2xl bg-[var(--primary)] px-6 text-[15px] font-bold text-[var(--on-primary)] shadow-md transition active:scale-[0.985] hover:opacity-93 disabled:opacity-55"
        >
          Commencer ({Math.min(Math.max(0, parsedCount), availableQuestions.length)} question
          {Math.min(Math.max(0, parsedCount), availableQuestions.length) > 1 ? 's' : ''})
        </button>
      }
    >
      <div className="space-y-3.5 pt-1 pb-2">
        {/* 1. Module Selector */}
        <div className="liquid-group rounded-2xl p-3.5">
          <label
            htmlFor="qb-module-select"
            className="mb-1.5 block text-xs font-semibold text-[var(--subtle)]"
          >
            Module
          </label>
          <select
            id="qb-module-select"
            value={selectedModuleId}
            onChange={(e) => handleModuleChange(e.target.value)}
            className="min-h-[46px] w-full rounded-xl border border-[var(--outline)]/70 bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] outline-none transition focus:border-[var(--primary)]"
          >
            <option value="all">Tous les modules ({modules.length})</option>
            {modules.map((mod) => (
              <option key={mod.id} value={mod.id}>
                {mod.code} — {mod.shortTitle || mod.title}
              </option>
            ))}
          </select>
        </div>

        {/* 2. Lesson Selector (STRICTLY scoped to selected module) */}
        <div className="liquid-group rounded-2xl p-3.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="qb-lesson-select"
              className="block text-xs font-semibold text-[var(--subtle)]"
            >
              Cours
            </label>
            <span className="font-mono-num text-[11px] font-bold text-[var(--primary)] tabular-nums">
              {availableQuestions.length} question{availableQuestions.length > 1 ? 's' : ''} disponible
              {availableQuestions.length > 1 ? 's' : ''}
            </span>
          </div>

          <select
            id="qb-lesson-select"
            value={selectedLessonId}
            onChange={(e) => {
              setSelectedLessonId(e.target.value);
              setErrorMsg(null);
            }}
            className="min-h-[46px] w-full rounded-xl border border-[var(--outline)]/70 bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] outline-none transition focus:border-[var(--primary)]"
          >
            <option value="all">
              {selectedModuleId === 'all'
                ? `Tous les cours (${moduleFilteredLessons.length})`
                : `Tous les cours du module (${moduleFilteredLessons.length})`}
            </option>
            {moduleFilteredLessons.map((lesson) => (
              <option key={lesson.id} value={lesson.id}>
                {lesson.title}
              </option>
            ))}
          </select>
        </div>

        {/* 3. Nombre de questions */}
        <div className="liquid-group rounded-2xl p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <label
              htmlFor="qb-count-input"
              className="block text-xs font-semibold text-[var(--subtle)]"
            >
              Nombre de questions
            </label>
            {availableQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCountRaw(String(Math.min(20, availableQuestions.length)));
                  setErrorMsg(null);
                }}
                className="text-[11px] font-semibold text-[var(--primary)] hover:underline"
              >
                Max : {availableQuestions.length}
              </button>
            )}
          </div>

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

        {/* 4. Type de questions : QCU / QCM / Mixte */}
        <div className="liquid-group rounded-2xl p-3.5">
          <span className="mb-2 block text-xs font-semibold text-[var(--subtle)]">
            Type de questions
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

        {/* Clear French Validation Error */}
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
