import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileJson,
  FileText,
  FolderPlus,
  Link2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson, Question } from '../../types';
import { importQuestionsBatch, type ValidatedQuestionInput } from '../../lib/firestoreData';
import { seedDefaultModules, uploadCourseLesson } from '../../lib/adminOps';
import { formatFriendlyFirestoreError } from '../../lib/firebase';
import { validateAndDedupeQuestions } from '../../lib/questionQuality';
import {
  isValidGoogleDriveUrl,
  smartClassifyModule,
  unpackAndClassifyFiles,
  type ClassifiedCourseFile,
  type ClassifiedJsonFile,
} from '../../lib/smartClassifier';
import { ConfirmDialog } from '../ConfirmDialog';

interface AdminImporterTabProps {
  adminUid: string;
  adminEmail: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  onRefreshData: () => Promise<void>;
}

interface ImportReport {
  savedCourses: number;
  savedQuestions: number;
  skippedDuplicates: number;
  rejectedInvalid: number;
  unmappedHints: number;
  warnings: string[];
}

const SAMPLE_JSON = `[
  {
    "questionType": "QCU",
    "difficulty": "Moyen",
    "prompt": "Quelle est la fréquence cardiaque normale au repos chez l'adulte ?",
    "options": ["40 à 55 bpm", "60 à 100 bpm", "110 à 130 bpm", "135 à 160 bpm"],
    "correctIndices": [1],
    "explanation": "• B (Vrai) : La norme physiologique est de 60 à 100 bpm. | النبض الطبيعي عند البالغ بين 60 و 100."
  }
]`;

export const AdminImporterTab: React.FC<AdminImporterTabProps> = ({
  adminUid,
  adminEmail,
  modules,
  lessons,
  questions,
  onRefreshData,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [defaultModuleId, setDefaultModuleId] = useState(modules[0]?.id || '');
  const [defaultLessonId, setDefaultLessonId] = useState('');
  const [jsonInput, setJsonInput] = useState('');
  const [busy, setBusy] = useState(false);

  // Staged unpacked files (courses + jsons)
  const [stagedCourses, setStagedCourses] = useState<ClassifiedCourseFile[]>([]);
  const [stagedJsons, setStagedJsons] = useState<ClassifiedJsonFile[]>([]);
  const [unpackWarnings, setUnpackWarnings] = useState<string[]>([]);

  // Google Drive import fields
  const [driveTitle, setDriveTitle] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [driveError, setDriveError] = useState<string | null>(null);

  // Validation & report state
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [pendingBatch, setPendingBatch] = useState<ValidatedQuestionInput[] | null>(null);
  const [pendingStats, setPendingStats] = useState<{
    duplicates: number;
    invalid: number;
    matchedByHint: number;
  } | null>(null);
  const [confirmSeed, setConfirmSeed] = useState(false);

  const selectedModuleLessons = useMemo(
    () => lessons.filter((l) => !defaultModuleId || l.moduleId === defaultModuleId),
    [lessons, defaultModuleId]
  );

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setBusy(true);
    setValidationErrors([]);
    try {
      const result = await unpackAndClassifyFiles(files, modules, lessons);
      setStagedCourses((prev) => [...prev, ...result.courses]);
      setStagedJsons((prev) => [...prev, ...result.jsons]);
      setUnpackWarnings(result.warnings);
      // If a single JSON file was picked, populate textarea quickly for easy preview
      if (result.jsons.length === 1 && !jsonInput.trim()) {
        setJsonInput(result.jsons[0].rawText);
      }
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handlePublishStagedFiles = async () => {
    if (stagedCourses.length === 0 && stagedJsons.length === 0) return;
    setBusy(true);
    setValidationErrors([]);
    let savedCourses = 0;
    let savedQuestions = 0;
    let skippedDuplicates = 0;
    let rejectedInvalid = 0;
    let unmappedHints = 0;
    const warnings: string[] = [...unpackWarnings];

    try {
      // 1) Save staged course documents (PDF / MD / TXT)
      for (const file of stagedCourses) {
        const mod = file.matchedModule || modules.find((m) => m.id === defaultModuleId) || modules[0];
        if (!mod) {
          warnings.push(`Aucun module disponible pour « ${file.fileName} ».`);
          rejectedInvalid += 1;
          continue;
        }
        await uploadCourseLesson({
          moduleId: mod.id,
          moduleTitle: mod.title,
          title: file.title,
          fileName: file.fileName,
          contentType: file.contentType,
          summaryText: file.summaryText,
          pdfBytes: file.pdfBytes,
          createdByUid: adminUid || adminEmail,
        });
        savedCourses += 1;
      }

      // 2) Validate & save staged JSON question banks
      const runningExisting = [...questions];
      const allAccepted: ValidatedQuestionInput[] = [];
      for (const jf of stagedJsons) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(jf.rawText);
        } catch {
          warnings.push(`JSON invalide : « ${jf.fileName} ».`);
          rejectedInvalid += 1;
          continue;
        }
        const rawList = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)
          ? (parsed as { questions: unknown[] }).questions
          : [];
        const rawObjs = rawList.filter(
          (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item))
        );
        const fallbackMod = jf.matchedModule || modules.find((m) => m.id === defaultModuleId);
        const fallbackLes = jf.matchedLesson || lessons.find((l) => l.id === defaultLessonId);

        const res = validateAndDedupeQuestions({
          rawItems: rawObjs,
          existingQuestions: runningExisting,
          modules,
          lessons,
          fallbackModule: fallbackMod,
          fallbackLesson: fallbackLes,
          source: 'json',
        });

        skippedDuplicates += res.duplicateCount;
        rejectedInvalid += res.invalidCount;
        unmappedHints += Math.max(0, res.accepted.length - res.matchedByHintCount - (fallbackLes ? res.accepted.length : 0));

        allAccepted.push(...res.accepted);
        // Track inside current session to block cross-file duplicates
        for (const a of res.accepted) {
          runningExisting.push({
            id: `tmp_${runningExisting.length}`,
            ...a,
          });
        }
      }

      if (allAccepted.length > 0) {
        const uploaded = await importQuestionsBatch(allAccepted, adminUid || adminEmail);
        savedQuestions = uploaded.count;
      }

      setStagedCourses([]);
      setStagedJsons([]);
      setUnpackWarnings([]);
      setReport({
        savedCourses,
        savedQuestions,
        skippedDuplicates,
        rejectedInvalid,
        unmappedHints,
        warnings,
      });
      await onRefreshData();
    } catch (err) {
      setValidationErrors([formatFriendlyFirestoreError(err)]);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestJsonImport = () => {
    setValidationErrors([]);
    if (!jsonInput.trim()) {
      setValidationErrors(['Collez un tableau JSON de questions ou importez un fichier .json.']);
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonInput);
    } catch (e) {
      setValidationErrors([`JSON invalide : ${e instanceof Error ? e.message : 'syntaxe incorrecte'}.`]);
      return;
    }
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)
      ? (parsed as { questions: unknown[] }).questions
      : null;

    if (!rawList || rawList.length === 0) {
      setValidationErrors(['Le JSON doit contenir un tableau non vide (ou { "questions": [...] }).']);
      return;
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
      source: 'json',
    });

    if (result.accepted.length === 0) {
      setValidationErrors(
        result.errors.length > 0
          ? result.errors.slice(0, 10)
          : [`Aucune nouvelle question valide (${result.duplicateCount} doublon(s) ignoré(s)).`]
      );
      return;
    }
    if (result.errors.length > 0) setValidationErrors(result.errors.slice(0, 6));
    setPendingStats({
      duplicates: result.duplicateCount,
      invalid: result.invalidCount,
      matchedByHint: result.matchedByHintCount,
    });
    setPendingBatch(result.accepted);
  };

  const executeJsonImport = async () => {
    if (!pendingBatch) return;
    const batchToUpload = pendingBatch;
    setPendingBatch(null);
    setBusy(true);
    try {
      const res = await importQuestionsBatch(batchToUpload, adminUid || adminEmail);
      setJsonInput('');
      setReport({
        savedCourses: 0,
        savedQuestions: res.count,
        skippedDuplicates: pendingStats?.duplicates || 0,
        rejectedInvalid: pendingStats?.invalid || 0,
        unmappedHints: Math.max(0, res.count - (pendingStats?.matchedByHint || 0)),
        warnings: [],
      });
      setPendingStats(null);
      await onRefreshData();
    } catch (err) {
      setValidationErrors([formatFriendlyFirestoreError(err)]);
    } finally {
      setBusy(false);
    }
  };

  const handleDriveImport = async () => {
    setDriveError(null);
    const cleanTitle = driveTitle.trim();
    const cleanUrl = driveUrl.trim();
    if (!cleanTitle) {
      setDriveError('Indiquez le titre du cours (ex: Le système respiratoire.pdf).');
      return;
    }
    if (!isValidGoogleDriveUrl(cleanUrl)) {
      setDriveError('Lien Google Drive invalide (doit commencer par https://drive.google.com/...).');
      return;
    }
    const mod = smartClassifyModule(cleanTitle, modules) || modules.find((m) => m.id === defaultModuleId) || modules[0];
    if (!mod) {
      setDriveError('Initialisez d’abord les modules par défaut.');
      return;
    }
    setBusy(true);
    try {
      await uploadCourseLesson({
        moduleId: mod.id,
        moduleTitle: mod.title,
        title: cleanTitle.replace(/\.pdf$/i, ''),
        fileName: cleanTitle.toLowerCase().endsWith('.pdf') ? cleanTitle : `${cleanTitle}.pdf`,
        contentType: 'pdf',
        driveUrl: cleanUrl,
        createdByUid: adminUid || adminEmail,
      });
      setDriveTitle('');
      setDriveUrl('');
      setReport({
        savedCourses: 1,
        savedQuestions: 0,
        skippedDuplicates: 0,
        rejectedInvalid: 0,
        unmappedHints: 0,
        warnings: [`Classé dans « ${mod.shortTitle || mod.title} ».`],
      });
      await onRefreshData();
    } catch (err) {
      setDriveError(formatFriendlyFirestoreError(err));
    } finally {
      setBusy(false);
    }
  };

  const executeSeedModules = async () => {
    setConfirmSeed(false);
    setBusy(true);
    try {
      const count = await seedDefaultModules(adminUid || adminEmail);
      setReport({
        savedCourses: 0,
        savedQuestions: 0,
        skippedDuplicates: 0,
        rejectedInvalid: 0,
        unmappedHints: 0,
        warnings: [`${count} modules IPS1 par défaut initialisés.`],
      });
      await onRefreshData();
    } catch (err) {
      setValidationErrors([formatFriendlyFirestoreError(err)]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Clearable Import Report */}
      {report && (
        <div className="rounded-[22px] border border-[var(--success)]/40 bg-[var(--success-soft)] p-4 text-xs text-[var(--success)]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Rapport d’import</span>
            </div>
            <button
              type="button"
              onClick={() => setReport(null)}
              aria-label="Effacer le rapport"
              className="rounded-lg p-1 hover:bg-black/5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono-num tabular-nums">
            <span>Cours ajoutés : <strong>{report.savedCourses}</strong></span>
            <span>QCM publiés : <strong>{report.savedQuestions}</strong></span>
            <span>Doublons ignorés : <strong>{report.skippedDuplicates}</strong></span>
            <span>Rejetés : <strong>{report.rejectedInvalid}</strong></span>
          </div>
          {report.warnings.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-4 opacity-90">
              {report.warnings.slice(0, 6).map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Multi-file PDF / Markdown / TXT / JSON / ZIP Smart Importer */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              Import intelligent (PDF, MD, JSON, ZIP)
            </h2>
            <p className="mt-0.5 text-xs text-[var(--subtle)]">
              Max 60 fichiers · 12 Mo/fichier · 35 Mo total. Classification automatique par module.
            </p>
          </div>
          {modules.length === 0 && (
            <button
              type="button"
              onClick={() => setConfirmSeed(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[var(--gold-soft)] px-3.5 text-xs font-bold text-[var(--gold-ink)]"
            >
              <FolderPlus className="h-4 w-4" />
              <span>Initialiser les modules par défaut</span>
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.md,.markdown,.txt,.json,.zip"
          onChange={(e) => void handleFilesSelected(e)}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          className="mt-4 flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--primary)]/45 bg-[var(--primary-soft)]/50 px-5 text-sm font-bold text-[var(--primary)] transition hover:bg-[var(--primary-soft)] disabled:opacity-60"
        >
          <Upload className="h-4.5 w-4.5" />
          <span>Sélectionner PDF, Markdown/TXT, JSON ou ZIP</span>
        </button>

        {unpackWarnings.length > 0 && (
          <div className="mt-3 rounded-2xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning)]">
            {unpackWarnings.map((w, i) => (
              <p key={i}>• {w}</p>
            ))}
          </div>
        )}

        {/* Staging Preview */}
        {(stagedCourses.length > 0 || stagedJsons.length > 0) && (
          <div className="mt-4 space-y-2.5 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)]/70 p-3.5">
            <p className="text-xs font-bold text-[var(--ink)]">
              Aperçu avant publication : {stagedCourses.length} cours · {stagedJsons.length} banque(s) JSON
            </p>
            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {stagedCourses.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)] px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                    <span className="truncate font-semibold text-[var(--ink)]">{c.title}</span>
                    <span className="uppercase text-[10px] font-bold text-[var(--subtle)]">
                      {c.contentType}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label={`Module pour ${c.title}`}
                      value={c.matchedModule?.id || ''}
                      onChange={(e) => {
                        const mod = modules.find((m) => m.id === e.target.value) || null;
                        setStagedCourses((prev) =>
                          prev.map((item) => (item.id === c.id ? { ...item, matchedModule: mod } : item))
                        );
                      }}
                      className="rounded-lg border border-[var(--outline)] bg-[var(--bg)] px-2 py-1 text-[11px]"
                    >
                      <option value="">Module…</option>
                      {modules.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.shortTitle || m.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setStagedCourses((prev) => prev.filter((item) => item.id !== c.id))}
                      aria-label="Retirer"
                      className="p-1 text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {stagedJsons.map((j) => (
                <div
                  key={j.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)] px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileJson className="h-4 w-4 shrink-0 text-[var(--gold-ink)] dark:text-[var(--gold)]" />
                    <span className="truncate font-semibold text-[var(--ink)]">{j.fileName}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStagedJsons((prev) => prev.filter((item) => item.id !== j.id))}
                    aria-label="Retirer"
                    className="p-1 text-[var(--danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handlePublishStagedFiles()}
              disabled={busy}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)] disabled:opacity-60"
            >
              {busy ? (
                <span className="mc-elastic-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span>{busy ? 'Importation en cours…' : 'Publier les fichiers sélectionnés'}</span>
            </button>
          </div>
        )}
      </section>

      {/* Google Drive Course Import Card */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Link2 className="h-5 w-5 text-[var(--primary)]" />
          <h2 className="font-display text-base font-bold text-[var(--ink)]">
            Importer un cours depuis Google Drive
          </h2>
        </div>
        <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            type="text"
            value={driveTitle}
            onChange={(e) => setDriveTitle(e.target.value)}
            placeholder="Le système respiratoire.pdf"
            className="min-h-[46px] rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
          />
          <input
            type="url"
            value={driveUrl}
            onChange={(e) => setDriveUrl(e.target.value)}
            placeholder="https://drive.google.com/file/d/..."
            className="min-h-[46px] rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
          />
        </div>
        {driveError && (
          <p className="mt-2 text-xs font-semibold text-[var(--danger)]">{driveError}</p>
        )}
        <button
          type="button"
          onClick={() => void handleDriveImport()}
          disabled={busy}
          className="mt-3 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--primary)]/35 bg-[var(--primary-soft)] px-4 text-sm font-bold text-[var(--primary)] transition hover:opacity-90 disabled:opacity-60"
        >
          <Link2 className="h-4 w-4" />
          <span>Classer et ajouter depuis Drive</span>
        </button>
      </section>

      {/* JSON Question Bank Paste Importer */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileJson className="h-5 w-5 text-[var(--primary)]" />
            <h2 className="font-display text-base font-bold text-[var(--ink)]">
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

        <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            aria-label="Module par défaut"
            value={defaultModuleId}
            onChange={(e) => {
              setDefaultModuleId(e.target.value);
              setDefaultLessonId('');
            }}
            className="min-h-[46px] rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
          >
            <option value="">— Module par défaut —</option>
            {modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} — {m.shortTitle || m.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Leçon par défaut"
            value={defaultLessonId}
            onChange={(e) => setDefaultLessonId(e.target.value)}
            className="min-h-[46px] rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
          >
            <option value="">— Leçon selon JSON —</option>
            {selectedModuleLessons.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
        </div>

        <textarea
          rows={8}
          value={jsonInput}
          onChange={(e) => setJsonInput(e.target.value)}
          placeholder='[{"questionType":"QCU","difficulty":"Moyen","prompt":"...","options":["..."],"correctIndices":[0],"explanation":"..."}]'
          className="mt-3.5 w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 p-3.5 font-mono-num text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--primary)]"
        />

        {validationErrors.length > 0 && (
          <div className="mt-3 space-y-1 rounded-2xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger)]">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Validation échouée</span>
            </div>
            <ul className="list-disc space-y-0.5 pl-4">
              {validationErrors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={handleRequestJsonImport}
            disabled={busy}
            className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-5 text-sm font-bold text-[var(--on-primary)] transition hover:opacity-92 disabled:opacity-60"
          >
            <Upload className="h-4 w-4" />
            <span>Valider et publier le JSON</span>
          </button>

          {modules.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmSeed(true)}
              disabled={busy}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-[var(--outline)] bg-[var(--bg)] px-4 text-xs font-semibold text-[var(--ink)] hover:border-[var(--gold)]"
            >
              <FolderPlus className="h-4 w-4" />
              <span>Initialiser modules IPS1</span>
            </button>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(pendingBatch)}
        title="Publier les questions ?"
        description={
          pendingBatch ? (
            <p>
              {pendingBatch.length} nouvelle{pendingBatch.length > 1 ? 's' : ''} question
              {pendingBatch.length > 1 ? 's' : ''} seront ajoutées à{' '}
              <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
                « {pendingBatch[0]?.lessonTitle || pendingBatch[0]?.moduleTitle || 'Banque QCM'} »
              </strong>{' '}
              et visibles par tous les étudiants.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Publier les questions"
        intent="primary"
        onCancel={() => setPendingBatch(null)}
        onConfirm={() => void executeJsonImport()}
      />

      <ConfirmDialog
        open={confirmSeed}
        title="Initialiser les modules par défaut ?"
        description={
          <p>
            Les 7 modules IPS1 standards seront ajoutés ou mis à jour dans{' '}
            <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
              « modules »
            </strong>{' '}
            sans supprimer vos cours existants.
          </p>
        }
        safeLabel="Annuler"
        confirmLabel="Initialiser les modules"
        intent="primary"
        onCancel={() => setConfirmSeed(false)}
        onConfirm={() => void executeSeedModules()}
      />
    </div>
  );
};
