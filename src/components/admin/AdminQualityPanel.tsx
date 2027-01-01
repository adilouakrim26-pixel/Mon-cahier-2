import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Flag,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import type { CourseModule, Lesson, Question } from '../../types';
import {
  auditContentQuality,
  deleteDraftQuestion,
  deleteQuestionReport,
  fetchDraftQuestions,
  fetchQuestionReports,
  publishDraftQuestions,
  REPORT_REASON_LABELS,
  updateQuestionReportStatus,
  type DraftQuestionItem,
  type QuestionReportRecord,
} from '../../lib/contentAudit';
import type { AdminActor } from '../../lib/securityOps';
import { formatFriendlyFirestoreError } from '../../lib/firebase';
import { indexToLetter } from '../../lib/sanitize';
import { ConfirmDialog } from '../ConfirmDialog';

interface AdminQualityPanelProps {
  actor: AdminActor;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  onRefreshData: () => Promise<void>;
}

const LETTERS = ['A', 'B', 'C', 'D'] as const;

export const AdminQualityPanel: React.FC<AdminQualityPanelProps> = ({
  actor,
  modules,
  lessons,
  questions,
  onRefreshData,
}) => {
  const [drafts, setDrafts] = useState<DraftQuestionItem[]>([]);
  const [reports, setReports] = useState<QuestionReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [previewDraftId, setPreviewDraftId] = useState<string | null>(null);
  const [confirmPublishAll, setConfirmPublishAll] = useState(false);

  const audit = useMemo(
    () => auditContentQuality(modules, lessons, questions),
    [modules, lessons, questions]
  );

  const reloadAdminLists = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, rRes] = await Promise.allSettled([
        fetchDraftQuestions(150),
        fetchQuestionReports(40),
      ]);
      if (dRes.status === 'fulfilled') setDrafts(dRes.value);
      if (rRes.status === 'fulfilled') setReports(rRes.value);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadAdminLists();
  }, [reloadAdminLists]);

  const handlePublishDrafts = async (ids: string[]) => {
    if (ids.length === 0) return;
    setConfirmPublishAll(false);
    setBusy(true);
    setNotice(null);
    try {
      const res = await publishDraftQuestions(ids, actor);
      setNotice({
        type: 'ok',
        text: `${res.published} brouillon(s) publié(s) pour les étudiants.`,
      });
      await onRefreshData();
      await reloadAdminLists();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDraft = async (id: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await deleteDraftQuestion(id, actor);
      setDrafts((prev) => prev.filter((d) => d.id !== id));
      setNotice({ type: 'ok', text: 'Brouillon supprimé.' });
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleReportStatus = async (reportId: string, status: 'open' | 'resolved') => {
    setBusy(true);
    try {
      await updateQuestionReportStatus(reportId, status, actor);
      setReports((prev) => prev.map((r) => (r.id === reportId ? { ...r, status } : r)));
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteReport = async (reportId: string) => {
    setBusy(true);
    try {
      await deleteQuestionReport(reportId, actor);
      setReports((prev) => prev.filter((r) => r.id !== reportId));
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const openReportsCount = reports.filter((r) => r.status === 'open').length;

  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
            notice.type === 'ok'
              ? 'border-[var(--success)]/45 bg-[var(--success-soft)] text-[var(--success)]'
              : 'border-[var(--danger)]/45 bg-[var(--danger-soft)] text-[var(--danger)]'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* 1. Content Quality Auditor */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-[var(--primary)]" />
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Qualité du contenu & audit
            </h3>
          </div>
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void reloadAdminLists()}
            aria-label="Actualiser l’audit"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--outline-soft)] text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* A/B/C/D answer balance */}
        <div className="mt-3.5 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 p-3.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--ink)]">
              Équilibre réponses QCU (A / B / C / D)
            </span>
            <span
              className={`font-semibold ${
                audit.isAnswerBalanceSkewed ? 'text-[var(--warning)]' : 'text-[var(--success)]'
              }`}
            >
              {audit.qcuTotal < 20
                ? `${audit.qcuTotal} QCU`
                : audit.isAnswerBalanceSkewed
                ? 'Déséquilibré'
                : 'Équilibré'}
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-4 gap-2">
            {LETTERS.map((letter, idx) => (
              <div key={letter} className="space-y-1 text-center">
                <div className="relative h-14 w-full overflow-hidden rounded-lg bg-[var(--surface-variant)]/70">
                  <div
                    className={`absolute bottom-0 left-0 right-0 transition-all ${
                      audit.isAnswerBalanceSkewed && audit.qcuLetterPercents[idx] > 45
                        ? 'bg-[var(--warning)]'
                        : 'bg-[var(--primary)]'
                    }`}
                    style={{ height: `${Math.min(100, audit.qcuLetterPercents[idx])}%` }}
                  />
                </div>
                <p className="font-mono-num text-[11px] font-bold text-[var(--ink)] tabular-nums">
                  {letter} · {audit.qcuLetterPercents[idx]}%
                </p>
                <p className="font-mono-num text-[10px] text-[var(--subtle)] tabular-nums">
                  ({audit.qcuLetterCounts[idx]})
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Concise Quality Checks */}
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 px-3 py-2">
            <p className="text-[11px] text-[var(--subtle)]">QCM à 1 seule réponse</p>
            <p
              className={`mt-0.5 font-mono-num text-base font-bold tabular-nums ${
                audit.qcmSingleAnswerIds.length > 0 ? 'text-[var(--warning)]' : 'text-[var(--success)]'
              }`}
            >
              {audit.qcmSingleAnswerIds.length}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 px-3 py-2">
            <p className="text-[11px] text-[var(--subtle)]">Explications manquantes</p>
            <p
              className={`mt-0.5 font-mono-num text-base font-bold tabular-nums ${
                audit.missingExplanationCount > 0 ? 'text-[var(--warning)]' : 'text-[var(--success)]'
              }`}
            >
              {audit.missingExplanationCount}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 px-3 py-2">
            <p className="text-[11px] text-[var(--subtle)]">Doublons probables</p>
            <p
              className={`mt-0.5 font-mono-num text-base font-bold tabular-nums ${
                audit.duplicatePromptCount > 0 ? 'text-[var(--warning)]' : 'text-[var(--success)]'
              }`}
            >
              {audit.duplicatePromptCount}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 px-3 py-2">
            <p className="text-[11px] text-[var(--subtle)]">Options/réponses invalides</p>
            <p
              className={`mt-0.5 font-mono-num text-base font-bold tabular-nums ${
                audit.invalidOptionOrAnswerIds.length > 0
                  ? 'text-[var(--danger)]'
                  : 'text-[var(--success)]'
              }`}
            >
              {audit.invalidOptionOrAnswerIds.length}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 px-3 py-2">
            <p className="text-[11px] text-[var(--subtle)]">Liens cassés (mod/cours)</p>
            <p
              className={`mt-0.5 font-mono-num text-base font-bold tabular-nums ${
                audit.brokenModuleRefCount + audit.brokenLessonRefCount > 0
                  ? 'text-[var(--danger)]'
                  : 'text-[var(--success)]'
              }`}
            >
              {audit.brokenModuleRefCount + audit.brokenLessonRefCount}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 px-3 py-2">
            <p className="text-[11px] text-[var(--subtle)]">Tailles PDF suspectes</p>
            <p
              className={`mt-0.5 font-mono-num text-base font-bold tabular-nums ${
                audit.suspiciousLessonSizeCount > 0 ? 'text-[var(--warning)]' : 'text-[var(--success)]'
              }`}
            >
              {audit.suspiciousLessonSizeCount}
            </p>
          </div>
        </div>
      </section>

      {/* 2. Draft → Preview → Publish */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye className="h-5 w-5 text-[var(--primary)]" />
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Brouillons avant publication ({drafts.length})
            </h3>
          </div>
          {drafts.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmPublishAll(true)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[var(--primary)] px-3 text-[11px] font-bold text-[var(--on-primary)] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Tout publier</span>
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-[var(--subtle)]">
          Les questions importées en brouillon restent invisibles pour les étudiants jusqu’à leur publication.
        </p>

        <div className="mt-3 max-h-64 divide-y divide-[var(--outline-soft)] overflow-y-auto pr-1">
          {loading ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">Chargement…</p>
          ) : drafts.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">Aucun brouillon en attente.</p>
          ) : (
            drafts.map((d) => {
              const expanded = previewDraftId === d.id;
              return (
                <div key={d.id} className="py-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewDraftId(expanded ? null : d.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="line-clamp-2 font-semibold text-[var(--ink)]">
                        [{d.questionType}] {d.prompt}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--subtle)]">
                        {d.lessonTitle || d.moduleTitle || d.moduleId} · Cliquer pour aperçu
                      </p>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePublishDrafts([d.id])}
                        className="rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--primary)] disabled:opacity-50"
                      >
                        Publier
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteDraft(d.id)}
                        aria-label="Supprimer le brouillon"
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {expanded && (
                    <div className="mt-2 space-y-1 rounded-xl bg-[var(--bg)] p-2.5 text-[11px]">
                      {d.options.map((opt, idx) => {
                        const isRight = d.correctIndices.includes(idx);
                        return (
                          <p
                            key={idx}
                            className={isRight ? 'font-bold text-[var(--success)]' : 'text-[var(--muted)]'}
                          >
                            {indexToLetter(idx)}. {opt} {isRight ? '✓' : ''}
                          </p>
                        );
                      })}
                      {d.explanation && (
                        <p className="mt-1 border-t border-[var(--outline-soft)] pt-1 text-[var(--subtle)]">
                          {d.explanation}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* 3. Student Question Reports Inbox */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flag className="h-5 w-5 text-[var(--primary)]" />
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Signalements étudiants ({openReportsCount} ouverts)
            </h3>
          </div>
        </div>

        <div className="mt-3 max-h-64 divide-y divide-[var(--outline-soft)] overflow-y-auto pr-1">
          {loading ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">Chargement…</p>
          ) : reports.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">
              Aucun signalement reçu pour le moment.
            </p>
          ) : (
            reports.map((r) => (
              <div key={r.id} className="py-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                          r.status === 'resolved'
                            ? 'bg-[var(--success-soft)] text-[var(--success)]'
                            : 'bg-[var(--warning-soft)] text-[var(--warning)]'
                        }`}
                      >
                        {r.status === 'resolved' ? 'Résolu' : 'Ouvert'}
                      </span>
                      <span className="font-semibold text-[var(--ink)]">
                        {REPORT_REASON_LABELS[r.reason]}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[var(--muted)]">{r.questionPrompt}</p>
                    {r.note && <p className="mt-0.5 text-[11px] italic text-[var(--ink)]">« {r.note} »</p>}
                    <p className="mt-0.5 text-[10px] text-[var(--subtle)]">
                      {r.reporterEmail || 'Étudiant'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {r.status === 'open' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReportStatus(r.id, 'resolved')}
                        className="rounded-lg bg-[var(--success-soft)] px-2 py-1 text-[11px] font-bold text-[var(--success)] disabled:opacity-50"
                      >
                        Résolu
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteReport(r.id)}
                      aria-label="Supprimer le signalement"
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <ConfirmDialog
        open={confirmPublishAll}
        title={`Publier ${drafts.length} brouillon(s) ?`}
        description={
          <p>
            Ces questions deviendront immédiatement visibles pour tous les étudiants après publication.
          </p>
        }
        safeLabel="Annuler"
        confirmLabel="Tout publier"
        intent="primary"
        onCancel={() => setConfirmPublishAll(false)}
        onConfirm={() => void handlePublishDrafts(drafts.map((d) => d.id))}
      />
    </div>
  );
};
