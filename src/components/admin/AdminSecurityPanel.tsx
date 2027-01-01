import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  Download,
  History,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  exportFullBackupZip,
  fetchAdminAuditLogs,
  fetchBackupMeta,
  fetchTrashItems,
  parseBackupArchive,
  purgeTrashEntry,
  restoreFromParsedBackup,
  restoreTrashEntry,
  type AdminActor,
  type AdminAuditEntry,
  type BackupMeta,
  type ParsedBackupBundle,
  type TrashEntry,
} from '../../lib/securityOps';
import { formatFriendlyFirestoreError } from '../../lib/firebase';
import { ConfirmDialog } from '../ConfirmDialog';
import { TriSpinLoader } from '../MicroMotions';

interface AdminSecurityPanelProps {
  actor: AdminActor;
  onRefreshData: () => Promise<void>;
}

const BACKUP_STALE_MS = 7 * 24 * 60 * 60 * 1000;

function formatTs(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'seconds' in value &&
    typeof (value as { seconds: unknown }).seconds === 'number'
  ) {
    return new Date((value as { seconds: number }).seconds * 1000).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return '—';
}

export const AdminSecurityPanel: React.FC<AdminSecurityPanelProps> = ({
  actor,
  onRefreshData,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [backupMeta, setBackupMeta] = useState<BackupMeta>({
    status: 'never',
    lastBackupAtMs: null,
    lastBackupBy: '',
  });
  const [trashItems, setTrashItems] = useState<TrashEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [pendingRestoreBundle, setPendingRestoreBundle] = useState<ParsedBackupBundle | null>(null);
  const [trashToPurge, setTrashToPurge] = useState<TrashEntry | null>(null);

  const reloadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [meta, trash, logs] = await Promise.all([
        fetchBackupMeta(),
        fetchTrashItems(25),
        fetchAdminAuditLogs(20),
      ]);
      setBackupMeta(meta);
      setTrashItems(trash);
      setAuditLogs(logs);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadAll();
  }, [reloadAll]);

  const isBackupWarning =
    backupMeta.status === 'never' ||
    backupMeta.status === 'error' ||
    !backupMeta.lastBackupAtMs ||
    Date.now() - backupMeta.lastBackupAtMs > BACKUP_STALE_MS;

  const handleExportBackup = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const meta = await exportFullBackupZip(actor);
      setBackupMeta(meta);
      setNotice({
        type: 'ok',
        text: `Sauvegarde ZIP téléchargée (${meta.counts?.modules ?? 0} modules, ${meta.counts?.lessons ?? 0} cours, ${meta.counts?.questions ?? 0} Q).`,
      });
      void reloadAll();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
      void fetchBackupMeta().then(setBackupMeta);
    } finally {
      setBusy(false);
    }
  };

  const handlePickRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    setBusy(true);
    try {
      const parsed = await parseBackupArchive(file);
      setPendingRestoreBundle(parsed);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Archive de sauvegarde invalide.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestoreBundle) return;
    const bundle = pendingRestoreBundle;
    setPendingRestoreBundle(null);
    setBusy(true);
    setNotice(null);
    try {
      const res = await restoreFromParsedBackup(bundle, actor);
      setNotice({
        type: 'ok',
        text: `Restauration fusionnée réussie (${res.restoredDocs} document(s) mis à jour).`,
      });
      await onRefreshData();
      await reloadAll();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreTrash = async (entry: TrashEntry) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await restoreTrashEntry(entry, actor);
      setNotice({
        type: 'ok',
        text: `« ${entry.title} » restauré (${res.restoredCount} élément(s)).`,
      });
      await onRefreshData();
      await reloadAll();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPurgeTrash = async () => {
    if (!trashToPurge) return;
    const entry = trashToPurge;
    setTrashToPurge(null);
    setBusy(true);
    setNotice(null);
    try {
      await purgeTrashEntry(entry, actor);
      setNotice({
        type: 'ok',
        text: `« ${entry.title} » supprimé définitivement de la corbeille.`,
      });
      await reloadAll();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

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

      {/* Backup & Restore */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--primary)]" />
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Sauvegardes & restauration
            </h3>
          </div>
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void reloadAll()}
            aria-label="Actualiser sécurité"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--outline-soft)] text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <p className="mt-1.5 text-xs leading-relaxed text-[var(--subtle)]">
          Exporte les modules, cours (métadonnées), questions, séries, examens et profils en archive
          ZIP locale. Les morceaux binaires PDF (chunks) sont exclus pour garder le fichier rapide.
        </p>

        <div
          className={`mt-3 rounded-2xl border px-3.5 py-2.5 text-xs ${
            isBackupWarning
              ? 'border-[var(--warning)]/45 bg-[var(--warning-soft)] text-[var(--warning)]'
              : 'border-[var(--outline-soft)] bg-[var(--bg)]/70 text-[var(--muted)]'
          }`}
        >
          {backupMeta.status === 'never' || !backupMeta.lastBackupAtMs ? (
            <span className="font-semibold">
              Aucune sauvegarde réussie enregistrée. Exportez une copie ZIP avant toute grosse modification.
            </span>
          ) : backupMeta.status === 'error' ? (
            <span className="font-semibold">
              Dernière tentative échouée ({backupMeta.lastError || 'erreur'}). Dernier backup OK :{' '}
              {formatTs(backupMeta.lastBackupAtMs)}.
            </span>
          ) : (
            <span>
              Dernière sauvegarde OK :{' '}
              <strong className="font-semibold text-[var(--ink)]">
                {formatTs(backupMeta.lastBackupAtMs)}
              </strong>
              {backupMeta.lastBackupBy ? ` · ${backupMeta.lastBackupBy}` : ''}
              {backupMeta.counts
                ? ` (${backupMeta.counts.modules} mod · ${backupMeta.counts.lessons} cours · ${backupMeta.counts.questions} Q)`
                : ''}
              {Date.now() - backupMeta.lastBackupAtMs > BACKUP_STALE_MS
                ? ' — plus de 7 jours.'
                : ''}
            </span>
          )}
        </div>

        <div className="mt-3.5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportBackup()}
            className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] disabled:opacity-55"
          >
            {busy ? <TriSpinLoader size={15} /> : <Download className="h-4 w-4" />}
            <span>Exporter sauvegarde (.zip)</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-4 text-xs font-bold text-[var(--ink)] hover:bg-[var(--surface-variant)]/50 disabled:opacity-55"
          >
            <Upload className="h-4 w-4" />
            <span>Restaurer (.zip / .json)</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,.json"
            className="hidden"
            onChange={(e) => void handlePickRestoreFile(e)}
          />
        </div>
      </section>

      {/* Soft-Delete Trash */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ArchiveRestore className="h-5 w-5 text-[var(--primary)]" />
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Corbeille de récupération ({trashItems.length})
            </h3>
          </div>
        </div>
        <p className="mt-1 text-xs text-[var(--subtle)]">
          Les cours et lots de QCM supprimés depuis cet onglet sont conservés ici quand leur taille le permet.
        </p>

        <div className="mt-3 max-h-60 divide-y divide-[var(--outline-soft)] overflow-y-auto pr-1">
          {loading ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">Chargement…</p>
          ) : trashItems.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">Corbeille vide.</p>
          ) : (
            trashItems.map((entry) => (
              <div key={entry.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[var(--ink)]">{entry.title}</p>
                  <p className="truncate text-[11px] text-[var(--subtle)]">
                    {entry.entityType === 'questions_batch'
                      ? `${entry.itemCount} question(s)`
                      : entry.entityType === 'module'
                      ? 'Module'
                      : 'Leçon (métadonnées)'}{' '}
                    · {formatTs(entry.deletedAt)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRestoreTrash(entry)}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-bold text-[var(--primary)] disabled:opacity-50"
                  >
                    <ArchiveRestore className="h-3.5 w-3.5" />
                    <span>Restaurer</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setTrashToPurge(entry)}
                    aria-label={`Supprimer définitivement ${entry.title}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Admin Audit Log */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-[var(--primary)]" />
          <h3 className="font-display text-base font-bold text-[var(--ink)]">
            Journal d’activité Admin ({auditLogs.length})
          </h3>
        </div>
        <p className="mt-1 text-xs text-[var(--subtle)]">
          Historique append-only des suppressions, restaurations et sauvegardes (visible Admin uniquement).
        </p>

        <div className="mt-3 max-h-60 divide-y divide-[var(--outline-soft)] overflow-y-auto pr-1">
          {loading ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">Chargement…</p>
          ) : auditLogs.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">
              Aucune action enregistrée pour le moment.
            </p>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ink)]">{log.summary}</span>
                  <span className="shrink-0 font-mono-num text-[10px] text-[var(--subtle)] tabular-nums">
                    {formatTs(log.createdAt)}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--subtle)]">
                  {log.action} · {log.actorEmail || 'admin'}
                </p>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Restore Preview & Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(pendingRestoreBundle)}
        title="Confirmer la restauration ?"
        description={
          pendingRestoreBundle ? (
            <div className="space-y-2 text-xs">
              <p>
                Cette archive sera <strong>fusionnée</strong> (merge) dans Firestore sans effacer les
                documents absents de l’archive :
              </p>
              <ul className="list-disc space-y-0.5 pl-4 text-[var(--ink)]">
                <li>{pendingRestoreBundle.counts.modules} module(s)</li>
                <li>{pendingRestoreBundle.counts.lessons} leçon(s)</li>
                <li>{pendingRestoreBundle.counts.questions} question(s)</li>
                <li>{pendingRestoreBundle.counts.quizzes} série(s)</li>
                <li>{pendingRestoreBundle.counts.exams} examen(s)</li>
              </ul>
              {pendingRestoreBundle.exportedAt && (
                <p className="text-[var(--subtle)]">
                  Date de l’export : {formatTs(Date.parse(pendingRestoreBundle.exportedAt) || pendingRestoreBundle.exportedAt)}
                </p>
              )}
              {pendingRestoreBundle.warnings.map((w, i) => (
                <p key={i} className="text-[var(--warning)]">
                  {w}
                </p>
              ))}
            </div>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Restaurer maintenant"
        intent="primary"
        onCancel={() => setPendingRestoreBundle(null)}
        onConfirm={() => void handleConfirmRestore()}
      />

      {/* Purge Trash Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(trashToPurge)}
        title="Supprimer définitivement de la corbeille ?"
        description={
          trashToPurge ? (
            <p>
              L’élément{' '}
              <strong className="font-semibold text-[var(--ink)]">
                « {trashToPurge.title} »
              </strong>{' '}
              ne pourra plus être restauré depuis la corbeille.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Purger"
        intent="destructive"
        onCancel={() => setTrashToPurge(null)}
        onConfirm={() => void handleConfirmPurgeTrash()}
      />
    </div>
  );
};
