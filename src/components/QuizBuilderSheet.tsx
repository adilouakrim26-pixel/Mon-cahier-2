import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Minus, Plus, Search, X } from 'lucide-react';
import type { ActiveQuizSession, CourseModule, Lesson, Question } from '../types';
import { lessonMatchesModule } from '../lib/firestoreData';
import {
  prioritizeQuestions,
  readExercisePrefs,
  saveExercisePrefs,
} from '../lib/studentState';
import { GlassSheet } from './GlassSheet';

interface QuizBuilderSheetProps {
  open: boolean;
  onClose: () => void;
  uid?: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  seenCounts?: Record<string, number>;
  initialLessonId?: string;
  initialModuleId?: string;
  onLaunch: (session: ActiveQuizSession) => void;
}

type FormatChoice = 'QCU' | 'QCM' | 'Mixte';

interface GroupedLessonSection {
  moduleId: string;
  label: string;
  lessons: Lesson[];
}

export const QuizBuilderSheet: React.FC<QuizBuilderSheetProps> = ({
  open,
  onClose,
  uid = 'anon',
  modules,
  lessons,
  questions,
  seenCounts,
  initialLessonId,
  initialModuleId,
  onLaunch,
}) => {
  const [selectedModuleId, setSelectedModuleId] = useState<string>('all');
  const [selectedLessonId, setSelectedLessonId] = useState<string>('all');
  const [lessonPickerOpen, setLessonPickerOpen] = useState(false);
  const [lessonSearch, setLessonSearch] = useState('');
  const [countRaw, setCountRaw] = useState<string>('20');
  const [format, setFormat] = useState<FormatChoice>('Mixte');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Sync initial module & lesson cleanly when sheet opens, prefilling saved exercise defaults
  useEffect(() => {
    if (!open) {
      setLessonPickerOpen(false);
      setLessonSearch('');
      return;
    }
    const savedPrefs = readExercisePrefs(uid);
    setErrorMsg(null);
    setFormat(savedPrefs.format);
    setLessonPickerOpen(false);
    setLessonSearch('');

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

    // Clamp preferred count to available pool size for this scope so student doesn't hit an error immediately
    const matchingCount = questions.filter((q) => {
      if (initLesson && q.lessonId !== initLesson.id) return false;
      if (!initLesson && initialModuleId && initialModuleId !== 'all') {
        const mod = modules.find((m) => m.id === initialModuleId);
        const modLessonIds = new Set(
          lessons
            .filter((l) => l.moduleId === initialModuleId || (mod ? lessonMatchesModule(l, mod) : false))
            .map((l) => l.id)
        );
        if (q.moduleId !== initialModuleId && (!q.lessonId || !modLessonIds.has(q.lessonId))) return false;
      }
      if (savedPrefs.format !== 'Mixte' && q.questionType !== savedPrefs.format) return false;
      return q.options.length >= 2 && q.correctIndices.length >= 1;
    }).length;

    const clampedDefault =
      matchingCount > 0 ? Math.min(savedPrefs.count, matchingCount) : savedPrefs.count;
    setCountRaw(String(Math.max(1, clampedDefault)));
  }, [open, uid, initialLessonId, initialModuleId, lessons, modules, questions]);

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

  // Per-lesson valid question counts for the currently chosen format (QCU/QCM/Mixte)
  const lessonCountsForFormat = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of questions) {
      if (!q.lessonId) continue;
      if (q.options.length < 2 || q.correctIndices.length < 1) continue;
      if (format !== 'Mixte' && q.questionType !== format) continue;
      map.set(q.lessonId, (map.get(q.lessonId) || 0) + 1);
    }
    return map;
  }, [questions, format]);

  // Group lessons under clear, non-selectable module dividers with live search filtering
  const groupedLessons: GroupedLessonSection[] = useMemo(() => {
    const q = lessonSearch.trim().toLowerCase();
    const matchesSearch = (l: Lesson) => {
      if (!q) return true;
      return [l.title, l.moduleTitle, ...l.keywords].filter(Boolean).join(' ').toLowerCase().includes(q);
    };

    if (selectedModuleId !== 'all' && selectedModule) {
      const list = moduleFilteredLessons.filter(matchesSearch);
      return list.length > 0
        ? [{ moduleId: selectedModule.id, label: `${selectedModule.code} — ${selectedModule.title}`, lessons: list }]
        : [];
    }

    const assigned = new Set<string>();
    const sections: GroupedLessonSection[] = [];
    for (const mod of modules) {
      const list = lessons.filter(
        (l) => (l.moduleId === mod.id || lessonMatchesModule(l, mod)) && matchesSearch(l)
      );
      list.forEach((l) => assigned.add(l.id));
      if (list.length > 0) {
        sections.push({
          moduleId: mod.id,
          label: `${mod.code} — ${mod.title}`,
          lessons: list,
        });
      }
    }
    const leftovers = lessons.filter((l) => !assigned.has(l.id) && matchesSearch(l));
    if (leftovers.length > 0) {
      sections.push({
        moduleId: '__other__',
        label: 'Autres cours',
        lessons: leftovers,
      });
    }
    return sections;
  }, [lessons, modules, moduleFilteredLessons, selectedModuleId, selectedModule, lessonSearch]);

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

  const selectedLessonObj = useMemo(
    () => (selectedLessonId !== 'all' ? lessons.find((l) => l.id === selectedLessonId) || null : null),
    [lessons, selectedLessonId]
  );

  const livePlannedCount = useMemo(() => {
    if (availableQuestions.length === 0) return 0;
    return Math.min(Math.max(1, parsedCount || 0), availableQuestions.length);
  }, [availableQuestions.length, parsedCount]);

  const liveScopeLabel = selectedLessonObj
    ? selectedLessonObj.title
    : selectedModule
    ? `${selectedModule.code ? `${selectedModule.code} · ` : ''}${selectedModule.shortTitle || selectedModule.title}`
    : `Tout le programme (${modules.length} modules)`;

  const handleModuleChange = (nextModId: string) => {
    setSelectedModuleId(nextModId);
    setSelectedLessonId('all');
    setLessonSearch('');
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

    const chosenLesson = selectedLessonObj;
    const chosenModule =
      selectedModule ||
      (chosenLesson ? modules.find((m) => m.id === chosenLesson.moduleId) || null : null);

    saveExercisePrefs(uid, { count: requested, format });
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
      questions: prioritizeQuestions(availableQuestions, seenCounts || {}, requested),
      startedAtMs: Date.now(),
    });
  };

  return (
    <GlassSheet
      open={open}
      onClose={onClose}
      title="Compose Ta Séance"
      subtitle="Ajustez le module, le cours, le nombre et le format en direct."
      maxWidthClass="max-w-[460px]"
      footer={
        <button
          type="button"
          onClick={handleGenerate}
          disabled={availableQuestions.length === 0 || exceedsAvailable || parsedCount < 1}
          className="flex min-h-[52px] w-full items-center justify-center rounded-[14px] bg-[var(--exercices)] px-6 text-[15px] font-bold text-white transition active:scale-[0.98] hover:opacity-92 disabled:opacity-45 dark:text-[#140F11]"
        >
          Commencer ({Math.min(Math.max(0, parsedCount), availableQuestions.length)} question
          {Math.min(Math.max(0, parsedCount), availableQuestions.length) > 1 ? 's' : ''})
        </button>
      }
    >
      <div className="space-y-3.5 pt-1 pb-2">
        {/* Live Interactive "Ma Séance" Preview Card (updates instantly with every tap) */}
        <div className="mc-stage-dark relative overflow-hidden rounded-[20px] p-4">
          <div className="pointer-events-none absolute -end-8 -top-8 h-28 w-28 rounded-full bg-[#60A5FA]/20 blur-2xl" />
          <div className="relative flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-condensed text-[11px] font-bold tracking-[0.14em] text-[#E6BC73] uppercase">
                  Ma séance en direct
                </span>
                <span className="rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-[#FAF5EC]">
                  {format}
                </span>
              </div>
              <p className="line-clamp-2 font-editorial text-[16px] font-bold leading-snug text-[#FAF5EC]">
                {liveScopeLabel}
              </p>
              <p className="text-[11px] font-medium text-[#FAF5EC]/75 tabular-nums">
                {availableQuestions.length > 0
                  ? `${availableQuestions.length} question${availableQuestions.length > 1 ? 's' : ''} disponible${availableQuestions.length > 1 ? 's' : ''} dans cette sélection`
                  : 'Aucune question disponible pour cette combinaison'}
              </p>
            </div>

            <div className="flex shrink-0 flex-col items-center justify-center rounded-[14px] border border-white/15 bg-white/10 px-3.5 py-2 text-center">
              <span className="font-condensed text-[30px] font-extrabold leading-none text-[#FAF5EC] tabular-nums">
                {livePlannedCount}
              </span>
              <span className="mt-0.5 font-condensed text-[10px] font-bold tracking-[0.12em] text-[#E6BC73] uppercase">
                Ques.
              </span>
            </div>
          </div>
        </div>
        {/* 1. Module Selector */}
        <div className="rounded-[16px] border border-[var(--outline)] bg-[var(--surface)] p-3.5">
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
            className="min-h-[46px] w-full rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] px-3.5 text-sm font-medium text-[var(--ink)] outline-none transition focus:border-[var(--exercices)]"
          >
            <option value="all">Tous les modules ({modules.length})</option>
            {modules.map((mod) => (
              <option key={mod.id} value={mod.id}>
                {mod.code} — {mod.title}
              </option>
            ))}
          </select>
        </div>

        {/* 2. Searchable Lesson Picker (same app font, non-selectable module dividers, 0-question disabled) */}
        <div className="rounded-[16px] border border-[var(--outline)] bg-[var(--surface)] p-3.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="block text-xs font-semibold text-[var(--subtle)]">Cours</span>
            <span className="font-mono-num text-[11px] font-semibold text-[var(--exercices)] tabular-nums">
              {availableQuestions.length} question{availableQuestions.length > 1 ? 's' : ''} disponible
              {availableQuestions.length > 1 ? 's' : ''}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setLessonPickerOpen((prev) => !prev)}
            aria-expanded={lessonPickerOpen}
            className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] px-3.5 py-2 text-start text-sm font-medium text-[var(--ink)] transition hover:border-[var(--exercices)]"
          >
            <span className="min-w-0 flex-1 break-words leading-snug">
              {selectedLessonObj
                ? selectedLessonObj.title
                : selectedModuleId === 'all'
                ? `Tous les cours (${moduleFilteredLessons.length})`
                : `Tous les cours du module (${moduleFilteredLessons.length})`}
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-[var(--subtle)] transition-transform ${
                lessonPickerOpen ? 'rotate-180' : ''
              }`}
              strokeWidth={1.8}
            />
          </button>

          {lessonPickerOpen && (
            <div className="mt-2.5 overflow-hidden rounded-[14px] border border-[var(--outline)] bg-[var(--surface)]">
              {/* Sticky Search Field */}
              <div className="sticky top-0 z-10 border-b border-[var(--outline)] bg-[var(--surface)] p-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 start-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--subtle)]"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={lessonSearch}
                    onChange={(e) => setLessonSearch(e.target.value)}
                    placeholder="Rechercher un cours…"
                    aria-label="Rechercher un cours"
                    className="min-h-[38px] w-full rounded-[10px] border border-[var(--outline)] bg-[var(--bg)] pe-8 ps-8 text-sm font-normal text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none focus:border-[var(--exercices)]"
                  />
                  {lessonSearch && (
                    <button
                      type="button"
                      onClick={() => setLessonSearch('')}
                      aria-label="Effacer la recherche"
                      className="absolute top-1/2 end-1.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-[var(--subtle)] hover:text-[var(--ink)]"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.8} />
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-[260px] overflow-y-auto overscroll-contain">
                {/* "All lessons" selectable row */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLessonId('all');
                    setLessonPickerOpen(false);
                    setErrorMsg(null);
                  }}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 border-b border-[var(--outline)] px-3.5 py-2 text-start text-sm transition ${
                    selectedLessonId === 'all'
                      ? 'bg-[var(--exercices-soft)] font-semibold text-[var(--exercices)]'
                      : 'font-medium text-[var(--ink)] hover:bg-[var(--surface-variant)]/55'
                  }`}
                >
                  <span>
                    {selectedModuleId === 'all'
                      ? `Tous les cours (${moduleFilteredLessons.length})`
                      : `Tous les cours du module (${moduleFilteredLessons.length})`}
                  </span>
                  {selectedLessonId === 'all' && <Check className="h-4 w-4 shrink-0" strokeWidth={2} />}
                </button>

                {groupedLessons.length === 0 ? (
                  <p className="px-3.5 py-5 text-center text-xs text-[var(--subtle)]">
                    Aucun cours ne correspond à « {lessonSearch} ».
                  </p>
                ) : (
                  groupedLessons.map((section) => (
                    <div key={section.moduleId}>
                      {/* Non-selectable Module Divider */}
                      <div
                        role="presentation"
                        className="border-y border-[var(--outline)] bg-[var(--surface-variant)]/70 px-3.5 py-1.5 text-[11px] font-semibold tracking-wide text-[var(--muted)] uppercase select-none"
                      >
                        {section.label}
                      </div>

                      {/* Selectable Lesson Items */}
                      <div className="divide-y divide-[var(--outline)]">
                        {section.lessons.map((lesson) => {
                          const qCount = lessonCountsForFormat.get(lesson.id) || 0;
                          const disabled = qCount === 0;
                          const active = selectedLessonId === lesson.id;

                          return (
                            <button
                              key={lesson.id}
                              type="button"
                              disabled={disabled}
                              onClick={() => {
                                if (disabled) return;
                                setSelectedLessonId(lesson.id);
                                setLessonPickerOpen(false);
                                setErrorMsg(null);
                              }}
                              className={`flex min-h-[46px] w-full items-center justify-between gap-2.5 px-3.5 py-2.5 text-start text-sm transition ${
                                disabled
                                  ? 'cursor-not-allowed bg-[var(--surface)] text-[var(--subtle)] opacity-55'
                                  : active
                                  ? 'bg-[var(--exercices-soft)] font-semibold text-[var(--exercices)]'
                                  : 'font-medium text-[var(--ink)] hover:bg-[var(--bg)]'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <p className="break-words leading-snug">{lesson.title}</p>
                                <p
                                  className={`mt-0.5 text-[11px] font-medium tabular-nums ${
                                    disabled ? 'text-[var(--subtle)]' : 'text-[var(--muted)]'
                                  }`}
                                >
                                  {disabled
                                    ? format === 'Mixte'
                                      ? '0 question disponible'
                                      : `0 question ${format} disponible`
                                    : `${qCount} question${qCount > 1 ? 's' : ''}`}
                                </p>
                              </div>
                              {active && !disabled && (
                                <Check className="h-4 w-4 shrink-0 text-[var(--exercices)]" strokeWidth={2} />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* 3. Nombre de questions + quick 1-tap presets */}
        <div className="rounded-[16px] border border-[var(--outline)] bg-[var(--surface)] p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <label
              htmlFor="qb-count-input"
              className="block text-xs font-semibold text-[var(--subtle)]"
            >
              Nombre de questions
            </label>
            {availableQuestions.length > 0 && (
              <span className="font-mono-num text-[11px] font-semibold text-[var(--exercices)] tabular-nums">
                Max : {availableQuestions.length}
              </span>
            )}
          </div>

          {/* 1-tap preset chips */}
          {availableQuestions.length > 0 && (
            <div className="mb-2.5 grid grid-cols-4 gap-1.5">
              {[10, 20, 30].map((preset) => {
                const disabled = preset > availableQuestions.length;
                const active = parsedCount === preset && !disabled;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setCountRaw(String(preset));
                      setErrorMsg(null);
                    }}
                    className={`min-h-[34px] rounded-[10px] border font-mono-num text-xs font-bold tabular-nums transition active:scale-95 disabled:opacity-35 ${
                      active
                        ? 'border-[var(--exercices)] bg-[var(--exercices-soft)] text-[var(--exercices)]'
                        : 'border-[var(--outline)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--exercices)]/60'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setCountRaw(String(availableQuestions.length));
                  setErrorMsg(null);
                }}
                className={`min-h-[34px] rounded-[10px] border font-mono-num text-xs font-bold tabular-nums transition active:scale-95 ${
                  parsedCount === availableQuestions.length
                    ? 'border-[var(--exercices)] bg-[var(--exercices-soft)] text-[var(--exercices)]'
                    : 'border-[var(--outline)] bg-[var(--bg)] text-[var(--exercices)] hover:border-[var(--exercices)]/60'
                }`}
              >
                Max
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => handleStep(-1)}
              aria-label="Diminuer le nombre de questions"
              className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] text-[var(--ink)] transition active:scale-95 hover:border-[var(--exercices)]"
            >
              <Minus className="h-5 w-5" strokeWidth={1.8} />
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
              className="h-[50px] min-w-0 flex-1 rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] text-center font-mono-num text-xl font-bold text-[var(--ink)] tabular-nums outline-none transition focus:border-[var(--exercices)] focus:ring-2 focus:ring-[var(--exercices)]/20"
            />

            <button
              type="button"
              onClick={() => handleStep(1)}
              aria-label="Augmenter le nombre de questions"
              className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] text-[var(--ink)] transition active:scale-95 hover:border-[var(--exercices)]"
            >
              <Plus className="h-5 w-5" strokeWidth={1.8} />
            </button>
          </div>
        </div>

        {/* 4. Type de questions : QCU / QCM / Mixte (no difficulty or timer added) */}
        <div className="rounded-[16px] border border-[var(--outline)] bg-[var(--surface)] p-3.5">
          <span className="mb-0.5 block text-xs font-semibold text-[var(--subtle)]">
            Type de questions
          </span>
          <p className="mb-2.5 text-[11px] text-[var(--muted)]">
            QCU : 1 bonne réponse · QCM : plusieurs bonnes réponses
          </p>
          <div className="grid grid-cols-3 gap-2">
            {(['QCU', 'QCM', 'Mixte'] as FormatChoice[]).map((opt) => {
              const active = format === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    setFormat(opt);
                    setErrorMsg(null);
                    if (selectedLessonId !== 'all') {
                      const remaining = questions.filter((q) => {
                        if (q.lessonId !== selectedLessonId) return false;
                        if (q.options.length < 2 || q.correctIndices.length < 1) return false;
                        if (opt !== 'Mixte' && q.questionType !== opt) return false;
                        return true;
                      }).length;
                      if (remaining === 0) {
                        setSelectedLessonId('all');
                      }
                    }
                  }}
                  aria-pressed={active}
                  className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-[12px] border text-sm font-semibold transition active:scale-[0.98] ${
                    active
                      ? 'border-[var(--exercices)] bg-[var(--exercices-soft)] text-[var(--exercices)]'
                      : 'border-[var(--outline)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active && <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />}
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Clear French Validation Error */}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-[14px] border border-[var(--mistake)]/40 bg-[var(--mistake-soft)] px-4 py-3 text-sm font-medium leading-snug text-[var(--mistake)]"
          >
            {errorMsg}
          </div>
        )}
      </div>
    </GlassSheet>
  );
};
