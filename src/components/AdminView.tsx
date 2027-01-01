import React, { useMemo, useState } from 'react';
import {
  FileText,
  GraduationCap,
  Moon,
  Play,
  Settings2,
  ShieldCheck,
  Sparkles,
  Upload,
  WifiOff,
} from 'lucide-react';
import type { CourseModule, ExamDef, Lesson, Question, QuizDef } from '../types';
import { sanitizeExternalUrl } from '../lib/sanitize';
import {
  getTonightSavedCount,
  pickPriorityLesson,
  resolveAiDisplayStatus,
  type AiGeneratorState,
} from '../lib/aiGenerator';
import { AdminImporterTab } from './admin/AdminImporterTab';
import { AdminPolycopTab } from './admin/AdminPolycopTab';
import { AdminExamsTab } from './admin/AdminExamsTab';
import { AdminManageTab } from './admin/AdminManageTab';
import { TriSpinLoader } from './MicroMotions';

type AdminSubTab = 'importer' | 'polycop' | 'examens' | 'ia' | 'gerer';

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
  onRunManualAi: (targetLessonId?: string) => void;
  onImportSuccess: () => Promise<void>;
}

export const AdminView: React.FC<AdminViewProps> = ({
  adminEmail,
  adminUid,
  modules,
  lessons,
  questions,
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
  const [adminTab, setAdminTab] = useState<AdminSubTab>('importer');
  const [selectedAiLessonId, setSelectedAiLessonId] = useState<string>('');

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

  const emptyLessonsCount = useMemo(() => {
    const qCounts = new Map<string, number>();
    for (const q of questions) {
      if (q.lessonId) qCounts.set(q.lessonId, (qCounts.get(q.lessonId) || 0) + 1);
    }
    return lessons.filter((l) => (qCounts.get(l.id) || 0) === 0).length;
  }, [lessons, questions]);

  const nextAiTarget = useMemo(
    () => pickPriorityLesson(lessons, questions),
    [lessons, questions]
  );

  const aiDisplayStatus = resolveAiDisplayStatus(aiState, isOnline, aiRunning);
  const tonightSaved = getTonightSavedCount(aiState);

  const heroKpis = [
    { label: 'Modules', value: modules.length },
    { label: 'Leçons', value: lessons.length },
    { label: 'PDF', value: pdfCount },
    { label: 'Questions', value: questions.length },
    { label: '0 Q', value: emptyLessonsCount, warn: emptyLessonsCount > 0 },
  ];

  const tabs: Array<{
    id: AdminSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'importer', label: 'Importer', icon: Upload },
    { id: 'polycop', label: 'Polycop', icon: FileText },
    { id: 'examens', label: 'Examens', icon: GraduationCap },
    { id: 'ia', label: 'IA', icon: Sparkles },
    { id: 'gerer', label: 'Gérer', icon: Settings2 },
  ];

  return (
    <div className="space-y-4 mc-animate-in">
      {/* Deep Emerald Admin Hero Card (#062C21) with live KPI strip */}
      <section className="rounded-[28px] border border-[#D4AF6A]/28 bg-[#062C21] p-5 sm:p-6 text-[#FFFEFA] shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F2D79A]">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span className="truncate">{adminEmail}</span>
          </div>
          {questionsVersion && (
            <span className="font-mono-num text-[11px] text-[#E1EFE7]/70 tabular-nums">
              v{questionsVersion}
            </span>
          )}
        </div>

        <h1 className="mt-1.5 font-editorial text-[28px] font-bold tracking-tight sm:text-[32px]">
          Administration
        </h1>

        {/* 5 Live KPI Tiles directly inside hero */}
        <div className="mt-4 grid grid-cols-5 gap-1.5 sm:gap-2.5">
          {heroKpis.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-2xl border border-white/10 bg-white/8 px-1.5 py-2.5 text-center backdrop-blur-sm"
            >
              <p
                className={`font-editorial text-lg font-bold leading-none sm:text-2xl tabular-nums ${
                  kpi.warn ? 'text-[#FCD34D]' : 'text-[#FFFEFA]'
                }`}
              >
                {kpi.value}
              </p>
              <p className="mt-1 text-[10px] font-medium text-[#E1EFE7]/80 sm:text-[11px]">
                {kpi.label}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Clean Segmented Sub-Tab Navigation (5 Exact Sub-Tabs) */}
      <div className="grid grid-cols-5 gap-1 rounded-[22px] border border-[var(--outline-soft)] bg-[var(--surface-variant)]/75 p-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = adminTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAdminTab(tab.id)}
              className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-[16px] px-1 text-[10px] sm:flex-row sm:gap-1.5 sm:text-xs font-bold transition whitespace-nowrap ${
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

      {/* Sub-Tab 1: Importer */}
      {adminTab === 'importer' && (
        <AdminImporterTab
          adminUid={adminUid}
          adminEmail={adminEmail}
          modules={modules}
          lessons={lessons}
          questions={questions}
          onRefreshData={onImportSuccess}
          onOpenDraftReview={() => setAdminTab('gerer')}
        />
      )}

      {/* Sub-Tab 2: Polycop */}
      {adminTab === 'polycop' && (
        <AdminPolycopTab
          adminUid={adminUid}
          adminEmail={adminEmail}
          modules={modules}
          lessons={lessons}
          onRefreshData={onImportSuccess}
        />
      )}

      {/* Sub-Tab 3: Examens */}
      {adminTab === 'examens' && (
        <AdminExamsTab
          adminUid={adminUid}
          adminEmail={adminEmail}
          modules={modules}
          lessons={lessons}
          questions={questions}
          exams={exams}
          onRefreshData={onImportSuccess}
        />
      )}

      {/* Sub-Tab 4: IA */}
      {adminTab === 'ia' && (
        <section className="space-y-4">
          <div className="mc-card rounded-[26px] p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)]">
                <Moon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                  Auto-génération nocturne
                </h2>
                <p className="text-xs text-[var(--subtle)]">
                  22h00–06h00 · 20 QCU / 30 min · Enregistrés en brouillon
                </p>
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
                className="flex min-h-[58px] w-full items-center justify-between gap-3 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 px-4 py-3 text-left transition hover:border-[var(--outline)]"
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

            <div className="mt-3">
              <label
                htmlFor="ai-target-lesson-select"
                className="mb-1 block text-[11px] font-semibold text-[var(--subtle)]"
              >
                Leçon cible pour le lot manuel (optionnel)
              </label>
              <select
                id="ai-target-lesson-select"
                value={selectedAiLessonId}
                onChange={(e) => setSelectedAiLessonId(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-3 text-xs font-medium text-[var(--ink)] outline-none focus:border-[var(--primary)]"
              >
                <option value="">
                  — Auto-priorité ({nextAiTarget?.lesson.title || 'moins couverte'}) —
                </option>
                {lessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title} ({l.moduleTitle || l.moduleId})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => onRunManualAi(selectedAiLessonId || undefined)}
              disabled={aiRunning || !isOnline || lessons.length === 0}
              className="mt-3 flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[var(--primary)] px-6 text-sm font-bold text-[var(--on-primary)] transition hover:opacity-92 disabled:opacity-55"
            >
              {aiRunning ? (
                <>
                  <TriSpinLoader size={17} />
                  <span>Génération de 20 QCU en brouillon…</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  <span>Générer 1 lot en brouillon (20 QCU)</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setAdminTab('gerer')}
              className="mt-2.5 flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-4 text-xs font-bold text-[var(--primary)] transition hover:border-[var(--primary)]"
            >
              <span>Relire et publier les brouillons →</span>
            </button>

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

            <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/70 px-3.5 py-3 text-xs leading-relaxed text-[var(--subtle)]">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" />
              <p>
                Hors ligne, l’auto-génération se met en pause sans consommer de quota et reprend
                automatiquement dès le retour du réseau. Pour les lots nocturnes téléphone éteint,
                utilisez le dossier{' '}
                <strong className="font-semibold text-[var(--ink)]">/github_nightly_qcu/</strong>{' '}
                sur GitHub Actions.
              </p>
            </div>
          </div>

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

      {/* Sub-Tab 5: Gérer */}
      {adminTab === 'gerer' && (
        <AdminManageTab
          adminUid={adminUid}
          adminEmail={adminEmail}
          modules={modules}
          lessons={lessons}
          questions={questions}
          questionsVersion={questionsVersion}
          studentCount={studentCount}
          isOnline={isOnline}
          onRefreshData={onImportSuccess}
        />
      )}
    </div>
  );
};
