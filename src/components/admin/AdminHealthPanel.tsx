import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  FileWarning,
  HardDrive,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { CourseModule, Lesson, Question } from '../../types';
import { testFirestoreConnection } from '../../lib/firebase';
import { fetchAppUpdateConfig, type AppUpdateConfig } from '../../lib/adminOps';
import { fetchBackupMeta, fetchTrashItems, type BackupMeta } from '../../lib/securityOps';
import {
  deleteCachedPdfsForLessons,
  estimateDeviceStorage,
  formatBytesCompact,
  inspectCachedPdfsIntegrity,
  type PdfIntegrityReport,
  type StorageEstimateInfo,
} from '../../lib/localCache';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../../lib/appVersion';
import { ConfirmDialog } from '../ConfirmDialog';

interface AdminHealthPanelProps {
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  questionsVersion?: number;
  studentCount?: number | null;
  isOnline: boolean;
}

const BACKUP_STALE_MS = 7 * 24 * 60 * 60 * 1000;

export const AdminHealthPanel: React.FC<AdminHealthPanelProps> = ({
  modules,
  lessons,
  questions,
  questionsVersion,
  studentCount = null,
  isOnline,
}) => {
  const [checking, setChecking] = useState(false);
  const [dbReachable, setDbReachable] = useState<boolean | null>(null);
  const [backupMeta, setBackupMeta] = useState<BackupMeta | null>(null);
  const [trashCount, setTrashCount] = useState<number | null>(null);
  const [updateCfg, setUpdateCfg] = useState<AppUpdateConfig | null>(null);
  const [storageInfo, setStorageInfo] = useState<StorageEstimateInfo | null>(null);
  const [pdfReport, setPdfReport] = useState<PdfIntegrityReport | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [confirmPurgeCorrupt, setConfirmPurgeCorrupt] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const runHealthCheck = useCallback(async () => {
    setChecking(true);
    setNotice(null);
    try {
      const [storage, connRes, metaRes, trashRes, updateRes] = await Promise.allSettled([
        estimateDeviceStorage(),
        isOnline ? testFirestoreConnection() : Promise.resolve(null),
        isOnline ? fetchBackupMeta() : Promise.resolve(null),
        isOnline ? fetchTrashItems(100) : Promise.resolve(null),
        isOnline ? fetchAppUpdateConfig() : Promise.resolve(null),
      ]);
      if (storage.status === 'fulfilled') setStorageInfo(storage.value);
      if (connRes.status === 'fulfilled') setDbReachable(connRes.value === null ? null : Boolean(connRes.value));
      if (metaRes.status === 'fulfilled' && metaRes.value) setBackupMeta(metaRes.value);
      if (trashRes.status === 'fulfilled' && trashRes.value) setTrashCount(trashRes.value.length);
      if (updateRes.status === 'fulfilled' && updateRes.value) setUpdateCfg(updateRes.value);
    } finally {
      setChecking(false);
    }
  }, [isOnline]);

  useEffect(() => {
    void runHealthCheck();
  }, [runHealthCheck]);

  const contentStats = useMemo(() => {
    const qByMod = new Map<string, number>();
    const qByLesson = new Map<string, number>();
    for (const q of questions) {
      if (q.moduleId) qByMod.set(q.moduleId, (qByMod.get(q.moduleId) || 0) + 1);
      if (q.lessonId) qByLesson.set(q.lessonId, (qByLesson.get(q.lessonId) || 0) + 1);
    }
    const emptyModules = modules.filter((m) => (qByMod.get(m.id) || 0) === 0).length;
    const emptyLessons = lessons.filter((l) => (qByLesson.get(l.id) || 0) === 0).length;
    const missingContentLessons = lessons.filter(
      (l) => !l.driveUrl && !(l.chunkCount && l.chunkCount > 0) && !l.summaryText?.trim()
    ).length;
    return { emptyModules, emptyLessons, missingContentLessons };
  }, [modules, lessons, questions]);

  const handleScanPdfs = async () => {
    setPdfBusy(true);
    setNotice(null);
    try {
      const report = await inspectCachedPdfsIntegrity();
      setPdfReport(report);
      setNotice(
        report.totalCached === 0
          ? 'Aucun PDF en cache local sur cet appareil.'
          : report.corruptLessonIds.length === 0
          ? `${report.validCount} PDF vérifiés (${formatBytesCompact(report.totalBytes)}) : en-têtes valides.`
          : `${report.corruptLessonIds.length} fichier(s) corrompu(s) détecté(s) sur ${report.totalCached}.`
      );
    } finally {
      setPdfBusy(false);
    }
  };

  const handlePurgeCorrupt = async () => {
    if (!pdfReport || pdfReport.corruptLessonIds.length === 0) return;
    setConfirmPurgeCorrupt(false);
    setPdfBusy(true);
    try {
      const removed = await deleteCachedPdfsForLessons(pdfReport.corruptLessonIds);
      const next = await inspectCachedPdfsIntegrity();
      setPdfReport(next);
      setNotice(`${removed} fichier(s) PDF corrompu(s) supprimé(s) du cache local.`);
    } finally {
      setPdfBusy(false);
    }
  };

  const backupIsStale =
    !backupMeta ||
    backupMeta.status !== 'ok' ||
    !backupMeta.lastBackupAtMs ||
    Date.now() - backupMeta.lastBackupAtMs > BACKUP_STALE_MS;

  return (
    <section className="mc-card rounded-[26px] p-5 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-[var(--primary)]" />
          <h3 className="font-display text-base font-bold text-[var(--ink)]">
            Santé du système (Admin)
          </h3>
        </div>
        <button
          type="button"
          disabled={checking}
          onClick={() => void runHealthCheck()}
          aria-label="Actualiser l’état de santé"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--outline-soft)] text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <p className="mt-1 text-xs text-[var(--subtle)]">
        App v{APP_VERSION_NAME} (code {APP_VERSION_CODE}) ·{' '}
        {questionsVersion ? `banque v${questionsVersion}` : 'version banque inconnue'}
      </p>

      {/* Core status rows */}
      <div className="mt-3.5 divide-y divide-[var(--outline-soft)] rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/55 px-3.5 text-xs">
        <div className="flex items-center justify-between gap-2 py-2.5">
          <span className="flex items-center gap-2 font-medium text-[var(--ink)]">
            <Database className="h-4 w-4 text-[var(--primary)]" />
            Réseau & Firestore
          </span>
          <span
            className={`font-semibold ${
              !isOnline
                ? 'text-[var(--warning)]'
                : dbReachable === false
                ? 'text-[var(--danger)]'
                : dbReachable === true
                ? 'text-[var(--success)]'
                : 'text-[var(--subtle)]'
            }`}
          >
            {!isOnline
              ? 'Hors ligne'
              : dbReachable === true
              ? 'Connecté'
              : dbReachable === false
              ? 'Erreur accès'
              : 'Vérification…'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 py-2.5">
          <span className="font-medium text-[var(--ink)]">Comptes étudiants (total agrégé)</span>
          <span className="font-mono-num font-semibold text-[var(--ink)] tabular-nums">
            {studentCount === null ? '—' : `${studentCount}`}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 py-2.5">
          <span className="font-medium text-[var(--ink)]">Dernière sauvegarde ZIP</span>
          <span
            className={`font-semibold ${
              backupIsStale ? 'text-[var(--warning)]' : 'text-[var(--success)]'
            }`}
          >
            {!backupMeta || backupMeta.status === 'never'
              ? 'Aucune'
              : backupMeta.status === 'error'
              ? 'Échec'
              : backupMeta.lastBackupAtMs
              ? `${Math.floor((Date.now() - backupMeta.lastBackupAtMs) / (24 * 3600 * 1000))} j`
              : 'OK'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 py-2.5">
          <span className="font-medium text-[var(--ink)]">Corbeille de récupération</span>
          <span className="font-mono-num font-semibold text-[var(--ink)] tabular-nums">
            {trashCount === null ? '—' : `${trashCount} élément(s)`}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 py-2.5">
          <span className="font-medium text-[var(--ink)]">Annonce mise à jour</span>
          <span className="text-[var(--muted)]">
            {updateCfg
              ? updateCfg.enabled
                ? `Active (code ${updateCfg.versionCode})`
                : 'Masquée'
              : '—'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 py-2.5">
          <span className="flex items-center gap-2 font-medium text-[var(--ink)]">
            <HardDrive className="h-4 w-4 text-[var(--primary)]" />
            Stockage local (cet appareil)
          </span>
          <span className="font-mono-num text-[var(--muted)] tabular-nums">
            {storageInfo?.supported
              ? `${formatBytesCompact(storageInfo.usageBytes)} / ${formatBytesCompact(storageInfo.quotaBytes)}`
              : 'Non estimé'}
          </span>
        </div>
      </div>

      {/* Quick Content Integrity Numbers */}
      <div className="mt-3.5 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/60 px-2 py-2.5">
          <p
            className={`font-editorial text-lg font-bold leading-none tabular-nums ${
              contentStats.emptyModules > 0 ? 'text-[var(--warning)]' : 'text-[var(--success)]'
            }`}
          >
            {contentStats.emptyModules}
          </p>
          <p className="mt-1 text-[10px] font-medium text-[var(--subtle)]">Modules 0 Q</p>
        </div>
        <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/60 px-2 py-2.5">
          <p
            className={`font-editorial text-lg font-bold leading-none tabular-nums ${
              contentStats.emptyLessons > 0 ? 'text-[var(--warning)]' : 'text-[var(--success)]'
            }`}
          >
            {contentStats.emptyLessons}
          </p>
          <p className="mt-1 text-[10px] font-medium text-[var(--subtle)]">Leçons 0 Q</p>
        </div>
        <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/60 px-2 py-2.5">
          <p
            className={`font-editorial text-lg font-bold leading-none tabular-nums ${
              contentStats.missingContentLessons > 0
                ? 'text-[var(--danger)]'
                : 'text-[var(--success)]'
            }`}
          >
            {contentStats.missingContentLessons}
          </p>
          <p className="mt-1 text-[10px] font-medium text-[var(--subtle)]">Sans PDF/résumé</p>
        </div>
      </div>

      {/* PDF Cache Integrity Action */}
      <div className="mt-3.5 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          disabled={pdfBusy}
          onClick={() => void handleScanPdfs()}
          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-3 text-xs font-bold text-[var(--ink)] hover:bg-[var(--surface-variant)]/50 disabled:opacity-50"
        >
          <FileWarning className="h-4 w-4 text-[var(--primary)]" />
          <span>{pdfBusy ? 'Vérification…' : 'Vérifier les PDF en cache'}</span>
        </button>

        {pdfReport && pdfReport.corruptLessonIds.length > 0 && (
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => setConfirmPurgeCorrupt(true)}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[var(--danger-soft)] px-3 text-xs font-bold text-[var(--danger)] disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            <span>Purger {pdfReport.corruptLessonIds.length} corrompu(s)</span>
          </button>
        )}
      </div>

      {notice && (
        <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)]/70 px-3 py-2 text-xs text-[var(--muted)]">
          {pdfReport && pdfReport.corruptLessonIds.length > 0 ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--warning)]" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--success)]" />
          )}
          <span>{notice}</span>
        </div>
      )}

      <ConfirmDialog
        open={confirmPurgeCorrupt}
        title="Supprimer les PDF corrompus du cache ?"
        description={
          <p>
            Seuls les{' '}
            <strong className="font-semibold text-[var(--ink)]">
              {pdfReport?.corruptLessonIds.length || 0} fichier(s) locaux invalides
            </strong>{' '}
            seront retirés de cet appareil. Les cours en ligne et votre progression ne sont pas touchés.
          </p>
        }
        safeLabel="Annuler"
        confirmLabel="Supprimer du cache"
        intent="destructive"
        onCancel={() => setConfirmPurgeCorrupt(false)}
        onConfirm={() => void handlePurgeCorrupt()}
      />
    </section>
  );
};
