import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BookText,
  CheckCircle2,
  Cloud,
  FileJson,
  FileText,
  GraduationCap,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import type {
  CourseModule,
  Difficulty,
  ExamDef,
  Lesson,
  Question,
  QuestionType,
  QuizDef,
} from '../types';
import { importQuestionsBatch, type ValidatedQuestionInput } from '../lib/firestoreData';
import { formatFriendlyFirestoreError } from '../lib/firebase';
import { sanitizeExternalUrl } from '../lib/sanitize';
import { ConfirmDialog } from './ConfirmDialog';

interface AdminViewProps {
  adminEmail: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  studentCount: number | null;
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
  quizzes,
  exams,
  studentCount,
  questionsVersion,
  onImportSuccess,
}) => {
  const [adminTab, setAdminTab] = useState<'overview' | 'import' | 'coverage'>('overview');
  const [defaultModuleId, setDefaultModuleId] = useState(modules[0]?.id || '');
  const [defaultLessonId, setDefaultLessonId] = useState('');
  const [jsonInput, setJsonInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [pendingBatch, setPendingBatch] = useState<ValidatedQuestionInput[] | null>(null);

  const pdfCount = useMemo(
    () =>
      lessons.filter(
        (l) =>
          Boolean(sanitizeExternalUrl(l.driveUrl)) ||
          Boolean(l.chunkCount && l.chunkCount > 0) ||
          l.contentType === 'pdf'
      ).length,
    [lessons]
  );

  const moduleBreakdown = useMemo(() => {
    const qCounts = new Map<string, number>();
    const lCounts = new Map<string, number>();
    for (const q of questions) {
      if (q.moduleId) qCounts.set(q.moduleId, (qCounts.get(q.moduleId) || 0) + 1);
    }
    for (const l of lessons) {
      if (l.moduleId) lCounts.set(l.moduleId, (lCounts.get(l.moduleId) || 0) + 1);
    }
    const maxQ = Math.max(1, ...Array.from(qCounts.values()));
    return modules.map((mod) => {
      const qCount = qCounts.get(mod.id) || 0;
      const lCount = lCounts.get(mod.id) || 0;
      return {
        mod,
        qCount,
        lCount,
        barPct: qCount > 0 ? Math.max(5, Math.round((qCount / maxQ) * 100)) : 2,
      };
    });
  }, [modules, lessons, questions]);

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

  const handleRequestImport = () => {
    const validated = validateAndParse();
    if (!validated) return;
    setPendingBatch(validated);
  };

  const executeImport = async () => {
    if (!pendingBatch) return;
    const batchToUpload = pendingBatch;
    setPendingBatch(null);

    setImporting(true);
    setFeedback(null);
    try {
      const res = await importQuestionsBatch(batchToUpload, adminEmail);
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

  const kpis = [
    {
      label: 'Cours',
      value: lessons.length,
      icon: FileText,
      bg: 'bg-[var(--info-soft)] text-[var(--info)]',
    },
    {
      label: 'QCM',
      value: questions.length,
      icon: Sparkles,
      bg: 'bg-[var(--primary-soft)] text-[var(--primary)]',
    },
    {
      label: 'PDF',
      value: pdfCount,
      icon: BookText,
      bg: 'bg-[var(--danger-soft)] text-[var(--danger)]',
    },
    {
      label: 'Examens',
      value: exams.length,
      icon: GraduationCap,
      bg: 'bg-[var(--violet-soft)] text-[var(--violet)]',
    },
    {
      label: 'Quiz IA',
      value: quizzes.length,
      icon: Cloud,
      bg: 'bg-[var(--success-soft)] text-[var(--success)]',
    },
    {
      label: 'Étudiants',
      value: studentCount !== null ? studentCount : '—',
      icon: Users,
      bg: 'bg-[var(--gold-soft)] text-[var(--gold-ink)] dark:text-[var(--gold)]',
    },
  ];

  return (
    <div className="space-y-5 mc-animate-in">
      {/* Emerald Admin Hero */}
      <section className="hero-emerald rounded-[28px] p-6 sm:p-7 shadow-md">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F2D79A]">
          <ShieldCheck className="h-4 w-4" />
          <span>{adminEmail}</span>
        </div>
        <h1 className="mt-1.5 font-editorial text-3xl sm:text-[34px] font-bold tracking-tight text-[#FFFEFA]">
          Administration
        </h1>
        <p className="mt-1.5 max-w-xl text-sm text-[#E1EFE7]/90">
          Importez vos lots QCM JSON et suivez la couverture de chaque module en un coup d’œil.
        </p>
        {questionsVersion && (
          <p className="mt-3 font-mono-num text-xs text-[#E1EFE7]/75 tabular-nums">
            questionsVersion : {questionsVersion} · {emptyLessonsCount} leçon
            {emptyLessonsCount > 1 ? 's' : ''} à 0 QCM
          </p>
        )}
      </section>

      {/* Clean Admin Sub-Navigation */}
      <div className="grid grid-cols-3 gap-1.5 rounded-[22px] border border-[var(--outline-soft)] bg-[var(--surface-variant)]/75 p-1.5">
        {[
          { id: 'overview', label: 'Aperçu', icon: BarChart3 },
          { id: 'import', label: 'Importer', icon: Upload },
          { id: 'coverage', label: 'Couverture', icon: FileJson },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = adminTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAdminTab(tab.id as 'overview' | 'import' | 'coverage')}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-[16px] px-2 text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
                active
                  ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                  : 'text-[var(--subtle)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {adminTab === 'overview' && (
        <div className="space-y-5">
          {/* 6 KPI Stat Tiles (2 cols on mobile, 3 on desktop — mirroring Android app) */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {kpis.map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className="mc-card flex items-center gap-3.5 rounded-[22px] p-4"
                >
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${kpi.bg}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-editorial text-2xl font-bold leading-none text-[var(--ink)] tabular-nums">
                      {kpi.value}
                    </p>
                    <p className="mt-1 text-xs font-medium text-[var(--subtle)]">{kpi.label}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* "Contenu par module" visual bar breakdown */}
          <section className="mc-card rounded-[26px] p-5 sm:p-6">
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              Contenu par module
            </h2>
            <p className="mt-0.5 text-xs text-[var(--subtle)]">
              Touchez un module pour ouvrir directement l’import JSON sur ce module.
            </p>

            <div className="mt-5 space-y-4">
              {moduleBreakdown.map(({ mod, lCount, qCount, barPct }) => (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => {
                    setDefaultModuleId(mod.id);
                    setDefaultLessonId('');
                    setAdminTab('import');
                  }}
                  className="block w-full text-left transition hover:opacity-85"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-semibold text-[var(--ink)]">
                      {mod.shortTitle || mod.title}
                    </span>
                    <span className="shrink-0 font-mono-num text-xs text-[var(--subtle)] tabular-nums">
                      {lCount} cours ·{' '}
                      <span className={qCount === 0 ? 'font-bold text-[var(--danger)]' : ''}>
                        {qCount} QCM
                      </span>
                    </span>
                  </div>
                  <div className="mt-2 flex h-2 w-full items-center overflow-hidden rounded-full bg-[var(--surface-variant)]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        qCount === 0 ? 'bg-[var(--danger)]/70' : 'bg-[var(--primary)]'
                      }`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {adminTab === 'import' && (
        <section className="mc-card rounded-[26px] p-5 sm:p-7">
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
              <label
                htmlFor="adm-mod"
                className="mb-1.5 block text-xs font-semibold text-[var(--muted)]"
              >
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
              <label
                htmlFor="adm-les"
                className="mb-1.5 block text-xs font-semibold text-[var(--muted)]"
              >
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
            <label
              htmlFor="adm-json"
              className="mb-1.5 block text-xs font-semibold text-[var(--muted)]"
            >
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
            <div className="mt-4 space-y-1 rounded-2xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] p-4 text-xs text-[var(--danger)]">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Validation échouée</span>
              </div>
              <ul className="list-disc space-y-0.5 pl-5">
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
            onClick={handleRequestImport}
            disabled={importing}
            className="mt-5 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-6 text-sm font-bold text-[var(--on-primary)] transition hover:opacity-92 disabled:opacity-60"
          >
            <Upload className="h-4 w-4" />
            <span>{importing ? 'Import en cours…' : 'Valider et importer vers Firestore'}</span>
          </button>

          <ConfirmDialog
            open={Boolean(pendingBatch)}
            title="Publier les questions ?"
            description={
              pendingBatch ? (
                <p>
                  {pendingBatch.length} question{pendingBatch.length > 1 ? 's' : ''} seront
                  ajoutées à{' '}
                  <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
                    «{' '}
                    {pendingBatch[0]?.lessonTitle ||
                      pendingBatch[0]?.moduleTitle ||
                      'Banque QCM'}{' '}
                    »
                  </strong>{' '}
                  et deviendront visibles par tous les étudiants.
                </p>
              ) : undefined
            }
            safeLabel="Annuler"
            confirmLabel="Publier les questions"
            intent="primary"
            onCancel={() => setPendingBatch(null)}
            onConfirm={() => void executeImport()}
          />
        </section>
      )}

      {adminTab === 'coverage' && (
        <section className="space-y-2.5">
          <div className="px-1">
            <h2 className="font-display text-base font-bold text-[var(--ink)]">
              Couverture par leçon ({emptyLessonsCount} sans QCM)
            </h2>
            <p className="text-xs text-[var(--subtle)]">
              Triée de la moins couverte à la plus couverte. Touchez une leçon pour importer.
            </p>
          </div>

          <div className="space-y-2">
            {lessonCoverage.length === 0 ? (
              <div className="mc-card rounded-2xl p-8 text-center text-sm text-[var(--subtle)]">
                Aucune leçon chargée.
              </div>
            ) : (
              lessonCoverage.map(({ lesson, count }) => (
                <button
                  key={lesson.id}
                  type="button"
                  onClick={() => {
                    setDefaultModuleId(lesson.moduleId);
                    setDefaultLessonId(lesson.id);
                    setFeedback(null);
                    setAdminTab('import');
                  }}
                  className="mc-card mc-card-hover flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-snug text-[var(--ink)]">
                      {lesson.title}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--subtle)]">
                      {lesson.moduleTitle || lesson.moduleId}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-xl px-2.5 py-1 font-mono-num text-xs font-bold tabular-nums ${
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
      )}
    </div>
  );
};
