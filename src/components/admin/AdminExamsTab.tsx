import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  GraduationCap,
  Trash2,
} from 'lucide-react';
import type { CourseModule, ExamDef, Lesson, Question } from '../../types';
import { createMockExam, deleteExamById } from '../../lib/adminOps';
import { formatFriendlyFirestoreError } from '../../lib/firebase';
import { buildStratifiedMockExam } from '../../lib/questionQuality';
import { ConfirmDialog } from '../ConfirmDialog';

interface AdminExamsTabProps {
  adminUid: string;
  adminEmail: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  exams: ExamDef[];
  onRefreshData: () => Promise<void>;
}

export const AdminExamsTab: React.FC<AdminExamsTabProps> = ({
  adminUid,
  adminEmail,
  modules,
  lessons,
  questions,
  exams,
  onRefreshData,
}) => {
  const [title, setTitle] = useState('');
  const [moduleId, setModuleId] = useState(modules[0]?.id || '');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [targetCount, setTargetCount] = useState(30);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [examToDelete, setExamToDelete] = useState<ExamDef | null>(null);

  const previewSample = useMemo(() => {
    if (!moduleId) return { selected: [], emptyLessons: [] };
    return buildStratifiedMockExam(questions, lessons, moduleId, Math.max(1, Math.min(100, targetCount)));
  }, [questions, lessons, moduleId, targetCount]);

  const handlePublish = async () => {
    setFeedback(null);
    const mod = modules.find((m) => m.id === moduleId);
    if (!mod) {
      setFeedback({ type: 'err', text: 'Choisissez un module cible.' });
      return;
    }
    const cleanTitle = title.trim() || `Examen blanc ${mod.shortTitle || mod.title}`;
    if (previewSample.selected.length === 0) {
      setFeedback({ type: 'err', text: 'Aucune question disponible dans ce module pour créer un examen.' });
      return;
    }
    setBusy(true);
    try {
      await createMockExam({
        title: cleanTitle,
        moduleId: mod.id,
        moduleTitle: mod.title,
        durationMinutes: Math.max(5, Math.min(240, durationMinutes)),
        questionIds: previewSample.selected.map((q) => q.id),
        createdByUid: adminUid || adminEmail,
      });
      setTitle('');
      setFeedback({
        type: 'ok',
        text: `Examen « ${cleanTitle} » publié (${previewSample.selected.length} Q · ${durationMinutes} min).`,
      });
      await onRefreshData();
    } catch (err) {
      setFeedback({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!examToDelete) return;
    const target = examToDelete;
    setExamToDelete(null);
    setBusy(true);
    try {
      await deleteExamById(target.id);
      setFeedback({ type: 'ok', text: `Examen « ${target.title} » supprimé.` });
      await onRefreshData();
    } catch (err) {
      setFeedback({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <GraduationCap className="h-5 w-5 text-[var(--primary)]" />
          <h2 className="font-display text-lg font-bold text-[var(--ink)]">
            Créer un examen blanc
          </h2>
        </div>

        <div className="mt-4 space-y-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Examen blanc Anatomie"
            className="min-h-[46px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
          />

          <select
            aria-label="Module de l’examen"
            value={moduleId}
            onChange={(e) => setModuleId(e.target.value)}
            className="min-h-[46px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm font-medium text-[var(--ink)] outline-none focus:border-[var(--primary)]"
          >
            {modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} — {m.shortTitle || m.title}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-[var(--muted)]">
                Durée (min : 5–240)
              </span>
              <input
                type="number"
                min={5}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value) || 30)}
                className="min-h-[46px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm font-mono-num tabular-nums text-[var(--ink)] outline-none focus:border-[var(--primary)]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-[var(--muted)]">
                Questions (1–100)
              </span>
              <input
                type="number"
                min={1}
                max={100}
                value={targetCount}
                onChange={(e) => setTargetCount(Number(e.target.value) || 20)}
                className="min-h-[46px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm font-mono-num tabular-nums text-[var(--ink)] outline-none focus:border-[var(--primary)]"
              />
            </label>
          </div>

          <div className="rounded-2xl border border-[var(--outline-soft)] bg-[var(--surface-variant)]/50 p-3 text-xs text-[var(--muted)]">
            Échantillonnage stratifié :{' '}
            <strong className="font-mono-num text-[var(--ink)]">
              {previewSample.selected.length}
            </strong>{' '}
            questions réparties entre les leçons du module.
          </div>

          {previewSample.emptyLessons.length > 0 && (
            <div className="flex items-start gap-2 rounded-2xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                {previewSample.emptyLessons.length} leçon(s) sans question :{' '}
                {previewSample.emptyLessons
                  .slice(0, 3)
                  .map((l) => l.title)
                  .join(', ')}
                {previewSample.emptyLessons.length > 3 ? '…' : ''}
              </p>
            </div>
          )}

          {feedback && (
            <div
              className={`flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
                feedback.type === 'ok'
                  ? 'border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]'
                  : 'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]'
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{feedback.text}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handlePublish()}
            disabled={busy || previewSample.selected.length === 0}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-5 text-sm font-bold text-[var(--on-primary)] transition hover:opacity-92 disabled:opacity-55"
          >
            <GraduationCap className="h-4 w-4" />
            <span>{busy ? 'Publication…' : 'Publier maintenant'}</span>
          </button>
        </div>
      </section>

      {/* Published Exams List */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <h3 className="font-display text-base font-bold text-[var(--ink)]">
          Examens publiés ({exams.length})
        </h3>

        <div className="mt-3 space-y-2.5">
          {exams.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">
              Aucun examen blanc publié pour le moment.
            </p>
          ) : (
            exams.map((exam) => (
              <div
                key={exam.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/60 p-3.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-bold text-[var(--ink)]">{exam.title}</p>
                    <span className="shrink-0 rounded-md bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--success)]">
                      {exam.status || 'live'}
                    </span>
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 font-mono-num text-xs text-[var(--subtle)] tabular-nums">
                    <span>{exam.moduleTitle || exam.moduleId}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {exam.durationMinutes} min
                    </span>
                    <span>·</span>
                    <span>{exam.questionCount} Q</span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setExamToDelete(exam)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--danger-soft)] px-3 text-xs font-bold text-[var(--danger)] transition hover:opacity-90"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Supprimer</span>
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(examToDelete)}
        title="Supprimer l’examen ?"
        description={
          examToDelete ? (
            <p>
              L’examen{' '}
              <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
                « {examToDelete.title} »
              </strong>{' '}
              sera retiré définitivement pour tous les étudiants.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Supprimer l’examen"
        intent="destructive"
        onCancel={() => setExamToDelete(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
};
