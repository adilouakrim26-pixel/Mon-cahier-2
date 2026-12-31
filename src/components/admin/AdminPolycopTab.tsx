import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FileText,
  Share2,
  Upload,
} from 'lucide-react';
import type { CourseModule, Lesson } from '../../types';
import { uploadCourseLesson } from '../../lib/adminOps';
import { formatFriendlyFirestoreError } from '../../lib/firebase';
import { sanitizeExternalUrl } from '../../lib/sanitize';
import { exportLessonsAsZip, unpackAndClassifyFiles } from '../../lib/smartClassifier';

interface AdminPolycopTabProps {
  adminUid: string;
  adminEmail: string;
  modules: CourseModule[];
  lessons: Lesson[];
  onRefreshData: () => Promise<void>;
}

export const AdminPolycopTab: React.FC<AdminPolycopTabProps> = ({
  adminUid,
  adminEmail,
  modules,
  lessons,
  onRefreshData,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);

  const [exportModuleId, setExportModuleId] = useState('all');
  const [zipping, setZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);
  const [zipResult, setZipResult] = useState<{
    blob: Blob;
    fileName: string;
    includedCount: number;
    skippedDrive: number;
  } | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);

  const targetLessons = useMemo(
    () =>
      exportModuleId === 'all'
        ? lessons
        : lessons.filter((l) => l.moduleId === exportModuleId),
    [lessons, exportModuleId]
  );

  const handleDirectUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadMsg(null);
    try {
      const unpacked = await unpackAndClassifyFiles(files, modules, lessons);
      let added = 0;
      for (const c of unpacked.courses) {
        const mod = c.matchedModule || modules[0];
        if (!mod) continue;
        await uploadCourseLesson({
          moduleId: mod.id,
          moduleTitle: mod.title,
          title: c.title,
          fileName: c.fileName,
          contentType: c.contentType,
          summaryText: c.summaryText,
          pdfBytes: c.pdfBytes,
          createdByUid: adminUid || adminEmail,
        });
        added += 1;
      }
      setUploadMsg(
        added > 0
          ? `${added} cours ajouté(s) et classé(s) automatiquement.`
          : 'Aucun fichier PDF/MD/TXT exploitable trouvé.'
      );
      if (added > 0) await onRefreshData();
    } catch (err) {
      setUploadMsg(formatFriendlyFirestoreError(err));
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleCreateZip = async () => {
    if (targetLessons.length === 0) return;
    setZipping(true);
    setZipResult(null);
    setShareNote(null);
    setZipProgress({ done: 0, total: targetLessons.length });
    try {
      const mod = modules.find((m) => m.id === exportModuleId);
      const label = mod ? mod.shortTitle || mod.title : 'Tous_les_modules';
      const result = await exportLessonsAsZip({
        lessons: targetLessons,
        modules,
        archiveLabel: label,
        onProgress: (done, total) => setZipProgress({ done, total }),
      });
      setZipResult(result);
    } finally {
      setZipping(false);
      setZipProgress(null);
    }
  };

  const handleDownloadZip = () => {
    if (!zipResult) return;
    const url = URL.createObjectURL(zipResult.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = zipResult.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleShareZip = async () => {
    if (!zipResult) return;
    setShareNote(null);
    try {
      const file = new File([zipResult.blob], zipResult.fileName, { type: 'application/zip' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Archive Polycops — Mon Cahier',
        });
        return;
      }
      handleDownloadZip();
      setShareNote('Partage natif indisponible — archive téléchargée localement.');
    } catch {
      handleDownloadZip();
    }
  };

  return (
    <div className="space-y-4">
      {/* Direct PDF / ZIP Uploader */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <h2 className="font-display text-base font-bold text-[var(--ink)]">
          Ajouter des Polycops / PDF
        </h2>
        <p className="mt-0.5 text-xs text-[var(--subtle)]">
          Les fichiers sont classés automatiquement dans le bon module et découpés pour la lecture hors ligne.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.md,.txt,.zip"
          onChange={(e) => void handleDirectUpload(e)}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="mt-3.5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-5 text-sm font-bold text-[var(--on-primary)] transition hover:opacity-92 disabled:opacity-60"
        >
          {uploading ? (
            <span className="mc-elastic-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          ) : (
            <Upload className="h-4 w-4" />
          )}
          <span>{uploading ? 'Classement en cours…' : 'Choisir des PDF / ZIP'}</span>
        </button>

        {uploadMsg && (
          <p className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--primary)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{uploadMsg}</span>
          </p>
        )}
      </section>

      {/* Archive ZIP Exporter */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Archive className="h-5 w-5 text-[var(--primary)]" />
          <h2 className="font-display text-base font-bold text-[var(--ink)]">
            Archive ZIP des Polycops
          </h2>
        </div>

        <select
          aria-label="Choisir le module à exporter"
          value={exportModuleId}
          onChange={(e) => {
            setExportModuleId(e.target.value);
            setZipResult(null);
            setShareNote(null);
          }}
          className="mt-3.5 min-h-[46px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm font-medium text-[var(--ink)] outline-none focus:border-[var(--primary)]"
        >
          <option value="all">Tous les modules ({lessons.length} cours)</option>
          {modules.map((m) => {
            const count = lessons.filter((l) => l.moduleId === m.id).length;
            return (
              <option key={m.id} value={m.id}>
                {m.shortTitle || m.title} ({count} cours)
              </option>
            );
          })}
        </select>

        <button
          type="button"
          onClick={() => void handleCreateZip()}
          disabled={zipping || targetLessons.length === 0}
          className="mt-3.5 flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-2xl border border-[var(--primary)]/35 bg-[var(--primary-soft)] px-5 text-sm font-bold text-[var(--primary)] transition hover:opacity-90 disabled:opacity-55"
        >
          {zipping ? (
            <>
              <span className="mc-elastic-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span>
                Préparation {zipProgress ? `${zipProgress.done}/${zipProgress.total}` : '…'}
              </span>
            </>
          ) : (
            <>
              <Archive className="h-4 w-4" />
              <span>Créer l’archive ZIP ({targetLessons.length} cours)</span>
            </>
          )}
        </button>

        {zipResult && (
          <div className="mt-4 space-y-2.5 rounded-2xl border border-[var(--success)]/35 bg-[var(--success-soft)] p-3.5">
            <p className="text-xs font-bold text-[var(--success)]">
              Archive prête : {zipResult.includedCount} cours inclus
              {zipResult.skippedDrive > 0 ? ` · ${zipResult.skippedDrive} lien(s) Drive listés dans INDEX.txt` : ''}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleDownloadZip}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)]"
              >
                <Download className="h-4 w-4" />
                <span>Enregistrer</span>
              </button>
              <button
                type="button"
                onClick={() => void handleShareZip()}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)]"
              >
                <Share2 className="h-4 w-4" />
                <span>Partager</span>
              </button>
            </div>
            {shareNote && <p className="text-[11px] text-[var(--muted)]">{shareNote}</p>}
          </div>
        )}
      </section>

      {/* Clean Published Lessons / PDFs List */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <h3 className="font-display text-base font-bold text-[var(--ink)]">
          Bibliothèque publiée ({lessons.length})
        </h3>
        <div className="mt-3 divide-y divide-[var(--outline-soft)]">
          {lessons.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">Aucun cours publié.</p>
          ) : (
            lessons.map((lesson) => {
              const isPdf = Boolean(
                sanitizeExternalUrl(lesson.driveUrl) ||
                  (lesson.chunkCount && lesson.chunkCount > 0) ||
                  lesson.contentType === 'pdf'
              );
              const badge = isPdf
                ? 'PDF'
                : lesson.contentType === 'markdown'
                ? 'Markdown'
                : 'Résumé';
              return (
                <div key={lesson.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FileText className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--ink)]">
                        {lesson.title}
                      </p>
                      <p className="truncate text-[11px] text-[var(--subtle)]">
                        {lesson.moduleTitle || lesson.moduleId}
                        {lesson.pageCount ? ` · ${lesson.pageCount} p.` : ''}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-lg px-2 py-0.5 text-[10px] font-bold uppercase ${
                      isPdf
                        ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                        : 'bg-[var(--info-soft)] text-[var(--info)]'
                    }`}
                  >
                    {badge}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
