import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, FileJson, ShieldCheck, Upload } from 'lucide-react';
import type { CourseModule, Difficulty, Lesson, Question, QuestionType } from '../types';
import { importQuestionsBatch, type ValidatedQuestionInput } from '../lib/firestoreData';
import { formatFriendlyFirestoreError } from '../lib/firebase';

interface AdminViewProps {
  adminEmail: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  questionsVersion?: number;
  onImportSuccess: () => Promise<void>;
}

const SAMPLE_JSON = `[
  {
    "questionType": "QCU",
    "difficulty": "Moyen",
    "prompt": "Quelle est la fréquence cardiaque normale au repos chez l'adulte ?",
    "options": [
      "40 à 55 bpm",
      "60 à 100 bpm",
      "110 à 130 bpm",
      "135 à 160 bpm"
    ],
    "correctIndices": [1],
    "explanation": "• B (Vrai) : La norme physiologique est de 60 à 100 battements/min. | النبض الطبيعي عند البالغ بين 60 و 100 ضربة في الدقيقة."
  }
]`;

export const AdminView: React.FC<AdminViewProps> = ({
  adminEmail,
  modules,
  lessons,
  questions,
  questionsVersion,
  onImportSuccess,
}) => {
  const [defaultModuleId, setDefaultModuleId] = useState(modules[0]?.id || '');
  const [defaultLessonId, setDefaultLessonId] = useState('');
  const [jsonInput, setJsonInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const lessonCoverage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of questions) {
      if (q.lessonId) counts.set(q.lessonId, (counts.get(q.lessonId) || 0) + 1);
    }
    return lessons
      .map((lesson) => ({
        lesson,
        count: counts.get(lesson.id) || 0,
      }))
      .sort((a, b) => a.count - b.count || a.lesson.title.localeCompare(b.lesson.title, 'fr'));
  }, [lessons, questions]);

  const emptyLessonsCount = useMemo(
    () => lessonCoverage.filter((item) => item.count === 0).length,
    [lessonCoverage]
  );

  const selectedModuleLessons = useMemo(
    () => lessons.filter((l) => !defaultModuleId || l.moduleId === defaultModuleId),
    [lessons, defaultModuleId]
  );

  const validateAndParse = (): ValidatedQuestionInput[] | null => {
    setValidationErrors([]);
    setFeedback(null);

    if (!jsonInput.trim()) {
      setValidationErrors(['Collez un tableau JSON de questions avant d’importer.']);
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonInput);
    } catch (e) {
      setValidationErrors([
        `JSON invalide : ${e instanceof Error ? e.message : 'syntaxe incorrecte'}.`,
      ]);
      return null;
    }

    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)
      ? (parsed as { questions: unknown[] }).questions
      : null;

    if (!rawList || rawList.length === 0) {
      setValidationErrors(['Le JSON doit contenir un tableau non vide (ou { "questions": [...] }).']);
      return null;
    }

    const fallbackMod = modules.find((m) => m.id === defaultModuleId);
    const fallbackLes = lessons.find((l) => l.id === defaultLessonId);

    const errors: string[] = [];
    const validated: ValidatedQuestionInput[] = [];

    rawList.forEach((rawItem, idx) => {
      const label = `Item #${idx + 1}`;
      if (!rawItem || typeof rawItem !== 'object') {
        errors.push(`${label} : objet invalide.`);
        return;
      }
      const item = rawItem as Record<string, unknown>;

      const prompt = typeof item.prompt === 'string' ? item.prompt.trim() : '';
      if (!prompt) {
        errors.push(`${label} : "prompt" manquant ou vide.`);
        return;
      }

      if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 8) {
        errors.push(`${label} : "options" doit contenir entre 2 et 8 choix.`);
        return;
      }
      const options = item.options.map((o) => String(o ?? '').trim());
      if (options.some((o) => !o)) {
        errors.push(`${label} : une option est vide.`);
        return;
      }

      const rawType = String(item.questionType || 'QCU').toUpperCase();
      if (rawType !== 'QCU' && rawType !== 'QCM') {
        errors.push(`${label} : "questionType" doit être "QCU" ou "QCM".`);
        return;
      }
      const questionType: QuestionType = rawType;

      if (!Array.isArray(item.correctIndices) || item.correctIndices.length === 0) {
        errors.push(`${label} : "correctIndices" doit être un tableau d’indices non vide.`);
        return;
      }
      const correctIndices = [...new Set(item.correctIndices.map((v) => Number(v)))];
      const invalidIdx = correctIndices.some(
        (ci) => !Number.isInteger(ci) || ci < 0 || ci >= options.length
      );
      if (invalidIdx) {
        errors.push(`${label} : un indice de "correctIndices" est hors bornes (0–${options.length - 1}).`);
        return;
      }
      if (questionType === 'QCU' && correctIndices.length !== 1) {
        errors.push(`${label} : un QCU doit avoir exactement 1 réponse correcte.`);
        return;
      }

      const rawDiff = String(item.difficulty || 'Moyen');
      const difficulty: Difficulty =
        rawDiff === 'Facile' || rawDiff === 'Difficile' ? rawDiff : 'Moyen';

      const targetModId =
        (typeof item.moduleId === 'string' && item.moduleId.trim()) || fallbackMod?.id || '';
      const targetMod = modules.find((m) => m.id === targetModId);
      const targetLesId =
        (typeof item.lessonId === 'string' && item.lessonId.trim()) || fallbackLes?.id || '';
      const targetLes = lessons.find((l) => l.id === targetLesId);

      if (!targetModId) {
        errors.push(`${label} : sélectionnez un module cible (ou ajoutez "moduleId").`);
        return;
      }

      const explanation =
        typeof item.explanation === 'string'
          ? item.explanation.trim()
          : item.explanation && typeof item.explanation === 'object'
          ? JSON.stringify(item.explanation)
          : '';

      validated.push({
        moduleId: targetModId,
        moduleTitle:
          (typeof item.moduleTitle === 'string' && item.moduleTitle.trim()) ||
          targetMod?.title ||
          targetModId,
        lessonId: targetLesId,
        lessonTitle:
          (typeof item.lessonTitle === 'string' && item.lessonTitle.trim()) ||
          targetLes?.title ||
          '',
        questionType,
        difficulty,
        prompt,
        options,
        correctIndices: correctIndices.sort((a, b) => a - b),
        explanation,
        source: 'json',
      });
    });

    if (errors.length > 0) {
      setValidationErrors(errors.slice(0, 12));
      return null;
    }
    return validated;
  };

  const handleImport = async () => {
    const validated = validateAndParse();
    if (!validated) return;

    setImporting(true);
    setFeedback(null);
    try {
      const res = await importQuestionsBatch(validated, adminEmail);
      setFeedback({
        type: 'ok',
        text: `${res.count} question${res.count > 1 ? 's' : ''} importée${
          res.count > 1 ? 's' : ''
        } · questionsVersion = ${res.version}`,
      });
      setJsonInput('');
      await onImportSuccess();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatFriendlyFirestoreError(err),
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6 mc-animate-in">
      {/* Stats Hero */}
      <section className="hero-emerald rounded-[28px] p-6 sm:p-8 shadow-md">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D4AF6A]">
              <ShieldCheck className="h-4 w-4" />
              <span>Administration · {adminEmail}</span>
            </div>
            <h1 className="mt-1.5 font-display text-3xl font-bold tracking-tight text-[#FFFEFA]">
              Couverture & Import JSON
            </h1>
            <p className="mt-2 text-sm text-[#E1EFE7]/90">
              Identifiez les leçons sans questions et importez des lots QCU/QCM validés avec mise à
              jour automatique de <code className="font-mono-num">app_config/sync</code>.
            </p>
          </div>

          <div className="flex items-center gap-7 border-t border-white/15 pt-4 sm:border-t-0 sm:pt-0 shrink-0">
            <div>
              <p className="font-mono-num text-3xl font-bold text-[#F2D79A] tabular-nums">
                {questions.length}
              </p>
              <p className="text-xs text-[#E1EFE7]/80">Questions totales</p>
            </div>
            <div>
              <p className="font-mono-num text-3xl font-bold text-[#FCA5A5] tabular-nums">
                {emptyLessonsCount}
              </p>
              <p className="text-xs text-[#E1EFE7]/80">Leçons à 0 QCM</p>
            </div>
          </div>
        </div>
        {questionsVersion && (
          <p className="mt-4 font-mono-num text-xs text-[#E1EFE7]/75">
            questionsVersion actuelle : {questionsVersion}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.05fr_0.95fr] items-start">
        {/* Strict JSON Batch Importer */}
        <section className="mc-card rounded-[28px] p-5 sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileJson className="h-5 w-5 text-[var(--primary)]" />
              <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                Importateur JSON QCU/QCM
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setJsonInput(SAMPLE_JSON)}
              className="text-xs font-semibold text-[var(--primary)] hover:underline whitespace-nowrap"
            >
              Insérer exemple
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="adm-mod" className="mb-1.5 block text-xs font-semibold text-[var(--muted)]">
                Module par défaut
              </label>
              <select
                id="adm-mod"
                value={defaultModuleId}
                onChange={(e) => {
                  setDefaultModuleId(e.target.value);
                  setDefaultLessonId('');
                }}
                className="min-h-[48px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
              >
                <option value="">— Choisir un module —</option>
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.shortTitle || m.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="adm-les" className="mb-1.5 block text-xs font-semibold text-[var(--muted)]">
                Leçon par défaut
              </label>
              <select
                id="adm-les"
                value={defaultLessonId}
                onChange={(e) => setDefaultLessonId(e.target.value)}
                className="min-h-[48px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
              >
                <option value="">— Aucune / selon JSON —</option>
                {selectedModuleLessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4">
            <label htmlFor="adm-json" className="mb-1.5 block text-xs font-semibold text-[var(--muted)]">
              Charge JSON (tableau de questions)
            </label>
            <textarea
              id="adm-json"
              rows={10}
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder='[{"questionType": "QCU", "difficulty": "Moyen", "prompt": "...", "options": ["..."], "correctIndices": [0], "explanation": "..."}]'
              className="w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 p-4 font-mono-num text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none focus:border-[var(--primary)]"
            />
          </div>

          {validationErrors.length > 0 && (
            <div className="mt-4 rounded-2xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] p-4 text-xs text-[var(--danger)] space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Validation échouée</span>
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {validationErrors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {feedback && (
            <div
              className={`mt-4 flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-medium ${
                feedback.type === 'ok'
                  ? 'border-[var(--success)]/45 bg-[var(--success-soft)] text-[var(--success)]'
                  : 'border-[var(--danger)]/45 bg-[var(--danger-soft)] text-[var(--danger)]'
              }`}
            >
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleImport()}
            disabled={importing}
            className="mt-5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-6 text-sm font-semibold text-[var(--on-primary)] transition hover:opacity-92 disabled:opacity-60"
          >
            <Upload className="h-4 w-4" />
            <span>{importing ? 'Import en cours…' : 'Valider et importer vers Firestore'}</span>
          </button>
        </section>

        {/* Lesson Coverage List (sorted lowest -> highest) */}
        <section className="mc-card overflow-hidden rounded-[28px]">
          <div className="border-b border-[var(--outline-soft)] px-5 py-4">
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              Couverture par leçon
            </h2>
            <p className="mt-0.5 text-xs text-[var(--subtle)]">
              Triée de la moins couverte à la plus couverte. Cliquez pour cibler l’import.
            </p>
          </div>

          <div className="max-h-[520px] overflow-y-auto divide-y divide-[var(--outline-soft)]">
            {lessonCoverage.length === 0 ? (
              <p className="p-8 text-center text-sm text-[var(--subtle)]">Aucune leçon chargée.</p>
            ) : (
              lessonCoverage.map(({ lesson, count }) => (
                <button
                  key={lesson.id}
                  type="button"
                  onClick={() => {
                    setDefaultModuleId(lesson.moduleId);
                    setDefaultLessonId(lesson.id);
                    setFeedback(null);
                  }}
                  className="flex min-h-[58px] w-full items-center justify-between gap-3 px-5 py-3 text-left transition hover:bg-[var(--surface-variant)]/55"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--ink)]">
                      {lesson.title}
                    </p>
                    <p className="truncate text-xs text-[var(--subtle)]">
                      {lesson.moduleTitle || lesson.moduleId}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-lg px-2.5 py-1 font-mono-num text-xs font-bold tabular-nums ${
                      count === 0
                        ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                        : count < 10
                        ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                        : 'bg-[var(--success-soft)] text-[var(--success)]'
                    }`}
                  >
                    {count} Q
                  </span>
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
