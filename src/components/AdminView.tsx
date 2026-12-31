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
  Loader2,
  Moon,
  Play,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  WifiOff,
} from 'lucide-react';
import type {
  CourseModule,
  ExamDef,
  Lesson,
  Question,
  QuizDef,
} from '../types';
import { importQuestionsBatch, type ValidatedQuestionInput } from '../lib/firestoreData';
import { formatFriendlyFirestoreError } from '../lib/firebase';
import { sanitizeExternalUrl } from '../lib/sanitize';
import { buildDeterministicSeries, validateAndDedupeQuestions } from '../lib/questionQuality';
import {
  getTonightSavedCount,
  pickPriorityLesson,
  resolveAiDisplayStatus,
  type AiGeneratorState,
} from '../lib/aiGenerator';
import { ConfirmDialog } from './ConfirmDialog';

interface AdminViewProps {
  adminEmail: string;
  adminUid: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  studentCount: number | null;
  questionsVersion?: number;
  isOnline: boolean;
  aiState: AiGeneratorState;
  aiRunning: boolean;
  onToggleAiSetting: (key: 'nightlyEnabled' | 'appOpenEnabled') => void;
  onRunManualAi: () => void;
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
  adminUid,
  modules,
  lessons,
  questions,
  quizzes,
  exams,
  studentCount,
  questionsVersion,
  isOnline,
  aiState,
  aiRunning,
  onToggleAiSetting,
  onRunManualAi,
  onImportSuccess,
}) => {
  const [adminTab, setAdminTab] = useState<'overview' | 'import' | 'coverage' | 'ia'>('overview');
  const [defaultModuleId, setDefaultModuleId] = useState(modules[0]?.id || '');
  const [defaultLessonId, setDefaultLessonId] = useState('');
  const [jsonInput, setJsonInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [pendingBatch, setPendingBatch] = useState<ValidatedQuestionInput[] | null>(null);
  const [pendingStats, setPendingStats] = useState<{
    duplicates: number;
    invalid: number;
    matchedByHint: number;
  } | null>(null);

  const seriesCount = useMemo(() => buildDeterministicSeries(questions, 20).length, [questions]);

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

  const nextAiTarget = useMemo(
    () => pickPriorityLesson(lessons, questions),
    [lessons, questions]
  );

  const aiDisplayStatus = resolveAiDisplayStatus(aiState, isOnline, aiRunning);
  const tonightSaved = getTonightSavedCount(aiState);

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

    const rawObjects = rawList.filter(
      (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item))
    );

    const result = validateAndDedupeQuestions({
      rawItems: rawObjects,
      existingQuestions: questions,
      modules,
      lessons,
      fallbackModule: fallbackMod,
      fallbackLesson: fallbackLes,
    });

    if (result.accepted.length === 0) {
      setValidationErrors(
        result.errors.length > 0
          ? result.errors.slice(0, 12)
          : [`Aucune nouvelle question valide (${result.duplicateCount} doublon(s) détecté(s)).`]
      );
      return null;
    }

    if (result.errors.length > 0) {
      setValidationErrors(result.errors.slice(0, 8));
    }

    setPendingStats({
      duplicates: result.duplicateCount,
      invalid: result.invalidCount,
      matchedByHint: result.matchedByHintCount,
    });
    return result.accepted;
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
      const res = await importQuestionsBatch(batchToUpload, adminUid || adminEmail);
      const dupNote = pendingStats && pendingStats.duplicates > 0 ? ` · ${pendingStats.duplicates} doublon(s) ignoré(s)` : '';
      setFeedback({
        type: 'ok',
        text: `${res.count} question${res.count > 1 ? 's' : ''} publiée${
          res.count > 1 ? 's' : ''
        }${dupNote} · v${res.version} (${seriesCount} séries actives)`,
      });
      setJsonInput('');
      setPendingStats(null);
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
      <div className="grid grid-cols-4 gap-1 rounded-[22px] border border-[var(--outline-soft)] bg-[var(--surface-variant)]/75 p-1.5">
        {[
          { id: 'overview', label: 'Aperçu', icon: BarChart3 },
          { id: 'import', label: 'Importer', icon: Upload },
          { id: 'coverage', label: 'Couverture', icon: FileJson },
          { id: 'ia', label: 'IA', icon: Sparkles },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = adminTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAdminTab(tab.id as 'overview' | 'import' | 'coverage' | 'ia')}
              className={`flex min-h-[44px] items-center justify-center gap-1 rounded-[16px] px-1.5 text-[11px] sm:gap-1.5 sm:px-2 sm:text-sm font-semibold transition whitespace-nowrap ${
                active
                  ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                  : 'text-[var(--subtle)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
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
                  {pendingBatch.length} nouvelle{pendingBatch.length > 1 ? 's' : ''} question
                  {pendingBatch.length > 1 ? 's' : ''} seront ajoutées à{' '}
                  <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
                    «{' '}
                    {pendingBatch[0]?.lessonTitle ||
                      pendingBatch[0]?.moduleTitle ||
                      'Banque QCM'}{' '}
                    »
                  </strong>{' '}
                  et deviendront visibles par tous les étudiants.
                  {pendingStats && (pendingStats.duplicates > 0 || pendingStats.invalid > 0) && (
                    <>
                      {' '}
                      ({pendingStats.duplicates} doublon{pendingStats.duplicates > 1 ? 's' : ''} et{' '}
                      {pendingStats.invalid} invalide{pendingStats.invalid > 1 ? 's' : ''} ignorés.)
                    </>
                  )}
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

      {adminTab === 'ia' && (
        <section className="space-y-4">
          <div className="mc-card rounded-[26px] p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                    Générateur QCU autonome
                  </h2>
                  <p className="text-xs text-[var(--subtle)]">
                    Lots stricts de 20 QCU sur la leçon la moins couverte.
                  </p>
                </div>
              </div>
            </div>

            {/* 3 Live Metric Tiles */}
            <div className="mt-5 grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/70 p-3 text-center">
                <p className="font-editorial text-2xl font-bold leading-none text-[var(--ink)] tabular-nums">
                  {tonightSaved}
                </p>
                <p className="mt-1.5 text-[11px] font-medium text-[var(--subtle)]">
                  QCU cette nuit
                </p>
              </div>
              <div className="rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/70 p-3 text-center">
                <p className="font-editorial text-2xl font-bold leading-none text-[var(--ink)] tabular-nums">
                  {aiState.successBatchesCount}
                </p>
                <p className="mt-1.5 text-[11px] font-medium text-[var(--subtle)]">
                  Lots réussis
                </p>
              </div>
              <div className="rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/70 p-3 text-center">
                <p
                  className={`font-display text-base font-bold leading-tight ${
                    aiDisplayStatus === 'running'
                      ? 'text-[var(--info)]'
                      : aiDisplayStatus === 'quota'
                      ? 'text-[var(--warning)]'
                      : aiDisplayStatus === 'pause'
                      ? 'text-[var(--subtle)]'
                      : aiDisplayStatus === 'error'
                      ? 'text-[var(--danger)]'
                      : 'text-[var(--success)]'
                  }`}
                >
                  {aiDisplayStatus === 'running'
                    ? 'En cours'
                    : aiDisplayStatus === 'quota'
                    ? 'Quota'
                    : aiDisplayStatus === 'pause'
                    ? 'Pause'
                    : aiDisplayStatus === 'error'
                    ? 'Erreur'
                    : 'Prêt'}
                </p>
                <p className="mt-1.5 text-[11px] font-medium text-[var(--subtle)]">Statut</p>
              </div>
            </div>

            {/* Automatic Trigger Toggles */}
            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                role="switch"
                aria-checked={aiState.nightlyEnabled}
                onClick={() => onToggleAiSetting('nightlyEnabled')}
                className="flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 px-4 py-3 text-left transition hover:border-[var(--outline)]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Moon className="h-4.5 w-4.5 shrink-0 text-[var(--primary)]" />
                  <span className="text-xs sm:text-sm font-semibold leading-snug text-[var(--ink)]">
                    Auto-génération nocturne (22h00–06h00 · 20 QCU / 30 min)
                  </span>
                </div>
                <span
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    aiState.nightlyEnabled ? 'bg-[var(--primary)]' : 'bg-[var(--outline)]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      aiState.nightlyEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={aiState.appOpenEnabled}
                onClick={() => onToggleAiSetting('appOpenEnabled')}
                className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 px-4 py-3 text-left transition hover:border-[var(--outline)]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Sparkles className="h-4.5 w-4.5 shrink-0 text-[var(--gold-ink)] dark:text-[var(--gold)]" />
                  <span className="text-xs sm:text-sm font-semibold leading-snug text-[var(--ink)]">
                    Vérifier à l’ouverture (Admin)
                  </span>
                </div>
                <span
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    aiState.appOpenEnabled ? 'bg-[var(--primary)]' : 'bg-[var(--outline)]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      aiState.appOpenEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            </div>

            {/* Next Priority Target Lesson */}
            {nextAiTarget && (
              <div className="mt-4 rounded-2xl border border-[var(--outline-soft)] bg-[var(--surface-variant)]/55 px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--subtle)]">
                  Prochaine leçon prioritaire
                </p>
                <p className="mt-0.5 text-sm font-bold text-[var(--ink)]">
                  {nextAiTarget.lesson.title}
                </p>
                <p className="mt-0.5 font-mono-num text-xs text-[var(--subtle)] tabular-nums">
                  {nextAiTarget.totalQuestions} Q total · {nextAiTarget.qcuCount} QCU ·{' '}
                  {nextAiTarget.hasRichContent ? 'Contenu riche' : 'Titre / programme IPS1'}
                </p>
              </div>
            )}

            {/* Manual Trigger Button */}
            <button
              type="button"
              onClick={onRunManualAi}
              disabled={aiRunning || !isOnline || lessons.length === 0}
              className="mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-6 text-sm font-bold text-[var(--on-primary)] transition hover:opacity-92 disabled:opacity-55"
            >
              {aiRunning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              <span>
                {aiRunning
                  ? 'Génération en cours (20 QCU)…'
                  : 'Lancer 1 lot maintenant (20 QCU)'}
              </span>
            </button>

            {/* Last Status Line with Timestamp */}
            <div className="mt-4 flex items-start justify-between gap-3 border-t border-[var(--outline-soft)] pt-3.5 text-xs">
              <p className="leading-relaxed text-[var(--muted)]">{aiState.lastMessage}</p>
              {aiState.lastStatusAtMs > 0 && (
                <span className="shrink-0 font-mono-num text-[11px] text-[var(--subtle)] tabular-nums">
                  {new Date(aiState.lastStatusAtMs).toLocaleTimeString('fr-FR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>

            {/* Offline & Cloud Notice */}
            <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/70 px-3.5 py-3 text-xs leading-relaxed text-[var(--subtle)]">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" />
              <p>
                Hors ligne, l’auto-génération se met en pause sans consommer de quota et reprend
                automatiquement dès le retour du réseau. Pour exécuter les lots de nuit même
                téléphone éteint, utilisez le dossier{' '}
                <strong className="font-semibold text-[var(--ink)]">/github_nightly_qcu/</strong>{' '}
                sur GitHub Actions.
              </p>
            </div>
          </div>

          {/* Compact Run History Log (last 15 runs) */}
          <div className="mc-card rounded-[26px] p-5 sm:p-6">
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Historique des lots ({aiState.history.length}/15)
            </h3>
            {aiState.history.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--subtle)]">
                Aucun lot exécuté pour l’instant depuis cet appareil.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[var(--outline-soft)]">
                {aiState.history.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start justify-between gap-3 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[var(--ink)]">
                        {entry.lessonTitle}
                      </p>
                      <p className="mt-0.5 font-mono-num text-[11px] text-[var(--subtle)] tabular-nums">
                        {new Date(entry.atMs).toLocaleString('fr-FR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        ·{' '}
                        {entry.trigger === 'nightly'
                          ? 'Nuit'
                          : entry.trigger === 'open'
                          ? 'Ouverture'
                          : 'Manuel'}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right font-mono-num text-[11px] tabular-nums">
                      <span
                        className={`font-bold ${
                          entry.status === 'quota'
                            ? 'text-[var(--warning)]'
                            : entry.status === 'error'
                            ? 'text-[var(--danger)]'
                            : 'text-[var(--success)]'
                        }`}
                      >
                        {entry.status === 'quota'
                          ? 'Quota'
                          : entry.status === 'error'
                          ? 'Échec'
                          : `+${entry.savedCount} QCU`}
                      </span>
                      {(entry.duplicatesSkipped > 0 || entry.qualitySkipped > 0) && (
                        <p className="text-[10px] text-[var(--subtle)]">
                          -{entry.duplicatesSkipped} doubl. · -{entry.qualitySkipped} qual.
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
