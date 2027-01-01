import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileJson,
  FileSearch,
  FileText,
  FolderPlus,
  Link2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson, Question } from '../../types';
import { importQuestionsBatch, type ValidatedQuestionInput } from '../../lib/firestoreData';
import { seedDefaultModules, uploadCourseLesson } from '../../lib/adminOps';
import { logAdminAction } from '../../lib/securityOps';
import { formatFriendlyFirestoreError } from '../../lib/firebase';
import {
  analyzeJsonQuestionBank,
  isValidGoogleDriveUrl,
  smartClassifyModule,
  unpackAndClassifyFiles,
  type ClassifiedCourseFile,
  type ClassifiedJsonFile,
  type MatchSource,
} from '../../lib/smartClassifier';
import { ConfirmDialog } from '../ConfirmDialog';
import { TriSpinLoader } from '../MicroMotions';

interface AdminImporterTabProps {
  adminUid: string;
  adminEmail: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  onRefreshData: () => Promise<void>;
  onOpenDraftReview?: () => void;
}

interface ImportReport {
  isDraft: boolean;
  savedCourses: number;
  updatedCourses: number;
  savedQuestions: number;
  skippedDuplicates: number;
  rejectedInvalid: number;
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

function MatchSourceBadge({ source }: { source: MatchSource }) {
  if (source === 'contenu') {
    return (
      <span className="inline-flex items-center rounded-md bg-[var(--success-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--success)]">
        Contenu lu ✓
      </span>
    );
  }
  if (source === 'nom') {
    return (
      <span className="inline-flex items-center rounded-md bg-[var(--gold-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--gold-ink)]">
        D’après le nom
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--warning)]">
      À vérifier
    </span>
  );
}

export const AdminImporterTab: React.FC<AdminImporterTabProps> = ({
  adminUid,
  adminEmail,
  modules,
  lessons,
  questions,
  onRefreshData,
  onOpenDraftReview,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [defaultModuleId, setDefaultModuleId] = useState(modules[0]?.id || '');
  const [defaultLessonId, setDefaultLessonId] = useState('');
  const [jsonInput, setJsonInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [busy, setBusy] = useState(false);

  // Staged unpacked files with deep pre-publish analysis
  const [stagedCourses, setStagedCourses] = useState<ClassifiedCourseFile[]>([]);
  const [stagedJsons, setStagedJsons] = useState<ClassifiedJsonFile[]>([]);
  const [unpackWarnings, setUnpackWarnings] = useState<string[]>([]);
  const [expandedDupJsonId, setExpandedDupJsonId] = useState<string | null>(null);

  // Google Drive import fields
  const [driveTitle, setDriveTitle] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [driveError, setDriveError] = useState<string | null>(null);

  // Validation & report state (Draft-first by default so nothing goes live accidentally!)
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [confirmPublishStaged, setConfirmPublishStaged] = useState(false);
  const [importAsDraft, setImportAsDraft] = useState(true);
  const [confirmSeed, setConfirmSeed] = useState(false);

  const actor = useMemo(
    () => ({ uid: adminUid || adminEmail, email: adminEmail }),
    [adminUid, adminEmail]
  );

  const selectedModuleLessons = useMemo(
    () => lessons.filter((l) => !defaultModuleId || l.moduleId === defaultModuleId),
    [lessons, defaultModuleId]
  );

  const stagedSummary = useMemo(() => {
    const coursesCount = stagedCourses.length;
    const validQuestionsCount = stagedJsons.reduce((acc, j) => acc + j.validQuestions.length, 0);
    const duplicateCount = stagedJsons.reduce((acc, j) => acc + j.duplicateCount, 0);
    const invalidCount = stagedJsons.reduce((acc, j) => acc + j.invalidCount, 0);
    const repairedCount = stagedJsons.reduce((acc, j) => acc + j.repairedCount, 0);
    const missingModuleCourses = stagedCourses.filter(
      (c) => !c.matchedModule && !modules.find((m) => m.id === defaultModuleId) && modules.length === 0
    ).length;

    return {
      coursesCount,
      validQuestionsCount,
      duplicateCount,
      invalidCount,
      repairedCount,
      missingModuleCourses,
      hasAnything: coursesCount > 0 || stagedJsons.length > 0,
    };
  }, [stagedCourses, stagedJsons, modules, defaultModuleId]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setAnalyzing(true);
    setValidationErrors([]);
    try {
      const result = await unpackAndClassifyFiles(files, modules, lessons, questions);
      setStagedCourses((prev) => [...prev, ...result.courses]);
      setStagedJsons((prev) => [...prev, ...result.jsons]);
      setUnpackWarnings(result.warnings);
    } finally {
      setAnalyzing(false);
      e.target.value = '';
    }
  };

  const handleAnalyzePastedJson = () => {
    setValidationErrors([]);
    const trimmed = jsonInput.trim();
    if (!trimmed) {
      setValidationErrors(['Collez un tableau JSON de questions ou importez un fichier .json.']);
      return;
    }

    const fallbackMod = modules.find((m) => m.id === defaultModuleId) ?? undefined;
    const fallbackLes = lessons.find((l) => l.id === defaultLessonId) ?? undefined;

    const analyzed = analyzeJsonQuestionBank({
      id: `pasted_${Date.now()}`,
      fileName: fallbackLes
        ? `${fallbackLes.title}.json`
        : fallbackMod
        ? `${fallbackMod.shortTitle || fallbackMod.title}.json`
        : 'Lot_JSON_colle.json',
      sizeBytes: new TextEncoder().encode(trimmed).byteLength,
      rawText: trimmed,
      existingQuestions: questions,
      modules,
      lessons,
      stagedCourses,
      overrideModule: defaultModuleId ? fallbackMod || null : undefined,
      overrideLesson: defaultLessonId ? fallbackLes || null : undefined,
    });

    if (analyzed.totalQuestions === 0 && analyzed.invalidCount > 0) {
      setValidationErrors(analyzed.sampleErrors);
      return;
    }

    setStagedJsons((prev) => [...prev, analyzed]);
    setJsonInput('');
  };

  const updateJsonTarget = (
    jsonId: string,
    nextMod: CourseModule | null | undefined,
    nextLes: Lesson | null | undefined,
    nextStagedCourse?: ClassifiedCourseFile | null
  ) => {
    setStagedJsons((prev) =>
      prev.map((item) => {
        if (item.id !== jsonId) return item;
        const reAnalyzed = analyzeJsonQuestionBank({
          id: item.id,
          fileName: item.fileName,
          sizeBytes: item.sizeBytes,
          rawText: item.rawText,
          existingQuestions: questions,
          modules,
          lessons,
          stagedCourses,
          overrideModule: nextMod,
          overrideLesson: nextLes,
          overrideStagedCourse: nextStagedCourse,
        });
        return {
          ...reAnalyzed,
          matchSource: 'nom',
          matchReason: nextStagedCourse
            ? `Affecté au cours de ce lot « ${nextStagedCourse.title} »`
            : nextLes
            ? `Affecté manuellement à « ${nextLes.title} »`
            : nextMod
            ? `Affecté manuellement au module « ${nextMod.shortTitle || nextMod.title} »`
            : reAnalyzed.matchReason,
        };
      })
    );
  };

  const executePublishStagedFiles = async () => {
    setConfirmPublishStaged(false);
    if (stagedCourses.length === 0 && stagedJsons.length === 0) return;
    setBusy(true);
    setValidationErrors([]);

    const visibility: 'draft' | 'public' = importAsDraft ? 'draft' : 'public';
    let savedCourses = 0;
    let updatedCourses = 0;
    let savedQuestions = 0;
    let skippedDuplicates = 0;
    let rejectedInvalid = 0;
    const warnings: string[] = [...unpackWarnings];

    try {
      const stagedCourseResolvedMap = new Map<
        string,
        { lessonId: string; lessonTitle: string; moduleId: string; moduleTitle: string }
      >();

      // 1) Upload or update staged courses FIRST so linked JSON questions get real lessonIds
      for (const file of stagedCourses) {
        const mod =
          file.matchedModule || modules.find((m) => m.id === defaultModuleId) || modules[0];
        if (!mod) {
          warnings.push(`Aucun module disponible pour « ${file.fileName} ».`);
          rejectedInvalid += 1;
          continue;
        }
        const isUpdating = Boolean(file.importAction === 'update_existing' && file.matchedLesson);
        const lessonTitle = isUpdating && file.matchedLesson
          ? file.matchedLesson.title
          : file.title.trim() || file.fileName;

        const savedId = await uploadCourseLesson({
          moduleId: mod.id,
          moduleTitle: mod.title,
          title: lessonTitle,
          fileName: file.fileName,
          contentType: file.contentType,
          summaryText: file.summaryText,
          pdfBytes: file.pdfBytes,
          pageCount: file.pageCount,
          createdByUid: adminUid || adminEmail,
          visibility,
          existingLessonId: isUpdating ? file.matchedLesson?.id : undefined,
        });

        stagedCourseResolvedMap.set(file.id, {
          lessonId: savedId,
          lessonTitle,
          moduleId: mod.id,
          moduleTitle: mod.title,
        });

        if (isUpdating) updatedCourses += 1;
        else savedCourses += 1;
      }

      // 2) Stage/publish JSON exercises (auto-binding newly created lessonIds & deduping across files)
      const seenFingerprints = new Set<string>();
      const allAccepted: ValidatedQuestionInput[] = [];

      for (const jf of stagedJsons) {
        skippedDuplicates += jf.duplicateCount;
        rejectedInvalid += jf.invalidCount;
        const linkedTarget = jf.linkedStagedCourseId
          ? stagedCourseResolvedMap.get(jf.linkedStagedCourseId)
          : undefined;

        for (const q of jf.validQuestions) {
          const fp = q.prompt.toLowerCase().replace(/\s+/g, ' ').trim();
          if (seenFingerprints.has(fp)) {
            skippedDuplicates += 1;
            continue;
          }
          seenFingerprints.add(fp);
          allAccepted.push(
            linkedTarget
              ? {
                  ...q,
                  moduleId: linkedTarget.moduleId,
                  moduleTitle: linkedTarget.moduleTitle,
                  lessonId: linkedTarget.lessonId,
                  lessonTitle: linkedTarget.lessonTitle,
                }
              : q
          );
        }
      }

      if (allAccepted.length > 0) {
        const uploaded = await importQuestionsBatch(allAccepted, adminUid || adminEmail, {
          visibility,
        });
        savedQuestions = uploaded.count;
      }

      void logAdminAction(actor, {
        action: importAsDraft ? 'import_draft_batch' : 'import_public_batch',
        entityType: 'questions_batch',
        summary: `${savedCourses} nouveau(x) cours, ${updatedCourses} mis à jour, ${savedQuestions} QCM importés (${visibility}).`,
      });

      setStagedCourses([]);
      setStagedJsons([]);
      setUnpackWarnings([]);
      setReport({
        isDraft: importAsDraft,
        savedCourses,
        updatedCourses,
        savedQuestions,
        skippedDuplicates,
        rejectedInvalid,
        warnings,
      });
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
    const mod =
      smartClassifyModule(cleanTitle, modules) ||
      modules.find((m) => m.id === defaultModuleId) ||
      modules[0];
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
        visibility: 'draft',
      });
      void logAdminAction(actor, {
        action: 'import_drive_draft',
        entityType: 'lesson',
        summary: `Cours Drive « ${cleanTitle} » ajouté en brouillon dans ${mod.shortTitle || mod.title}.`,
      });
      setDriveTitle('');
      setDriveUrl('');
      setReport({
        isDraft: true,
        savedCourses: 1,
        updatedCourses: 0,
        savedQuestions: 0,
        skippedDuplicates: 0,
        rejectedInvalid: 0,
        warnings: [`Classé en brouillon dans « ${mod.shortTitle || mod.title} » (à publier dans Gérer → Qualité).`],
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
        isDraft: false,
        savedCourses: 0,
        updatedCourses: 0,
        savedQuestions: 0,
        skippedDuplicates: 0,
        rejectedInvalid: 0,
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
      {/* Final Confirmation Report */}
      {report && (
        <div
          className={`rounded-[22px] border p-4 text-xs ${
            report.isDraft
              ? 'border-[var(--gold)]/45 bg-[var(--gold-soft)] text-[var(--gold-ink)] dark:text-[var(--gold)]'
              : 'border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              {report.isDraft ? (
                <Eye className="h-4 w-4 shrink-0" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              )}
              <span>
                {report.isDraft
                  ? 'Enregistré en brouillon (non visible aux étudiants)'
                  : 'Publication terminée'}
              </span>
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
          <div className="mt-2 grid grid-cols-2 gap-2 font-mono-num tabular-nums sm:grid-cols-4">
            <span>
              Nouveaux cours : <strong>{report.savedCourses}</strong>
            </span>
            {report.updatedCourses > 0 && (
              <span>
                Mis à jour : <strong>{report.updatedCourses}</strong>
              </span>
            )}
            <span>
              QCM importés : <strong>{report.savedQuestions}</strong>
            </span>
            <span>
              Doublons ignorés : <strong>{report.skippedDuplicates}</strong>
            </span>
            <span>
              Invalides : <strong>{report.rejectedInvalid}</strong>
            </span>
          </div>
          {report.warnings.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-4 opacity-90">
              {report.warnings.slice(0, 6).map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          {report.isDraft && onOpenDraftReview && (
            <button
              type="button"
              onClick={onOpenDraftReview}
              className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[var(--primary)] px-3.5 text-xs font-bold text-[var(--on-primary)] transition hover:opacity-90"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Relire et publier les brouillons</span>
            </button>
          )}
        </div>
      )}

      {/* Multi-file PDF / Markdown / TXT / JSON / ZIP Smart Importer + Pre-Publish Report */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              Importer & vérifier avant publication
            </h2>
            <p className="mt-0.5 text-xs text-[var(--subtle)]">
              Analyse les PDF, résumés, QCM et ZIP, relie les exercices aux cours et protège en brouillon par défaut.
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
          disabled={busy || analyzing}
          className="mt-4 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--primary)]/45 bg-[var(--primary-soft)]/50 px-5 text-sm font-bold text-[var(--primary)] transition hover:bg-[var(--primary-soft)] disabled:opacity-60"
        >
          {analyzing ? (
            <TriSpinLoader size={17} />
          ) : (
            <Upload className="h-4.5 w-4.5" />
          )}
          <span>
            {analyzing
              ? 'Lecture du contenu des fichiers en cours…'
              : 'Sélectionner PDF, Markdown/TXT, JSON ou ZIP'}
          </span>
        </button>

        {unpackWarnings.length > 0 && (
          <div className="mt-3 rounded-2xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning)]">
            {unpackWarnings.map((w, i) => (
              <p key={i}>• {w}</p>
            ))}
          </div>
        )}

        {/* RAPPORT AVANT IMPORTATION (Pre-Import Staging Inspection Card) */}
        {stagedSummary.hasAnything && (
          <div className="mt-4 space-y-3 rounded-2xl border border-[var(--primary)]/35 bg-[var(--bg)]/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--outline-soft)] pb-3">
              <div className="flex items-center gap-2">
                <FileSearch className="h-4.5 w-4.5 text-[var(--primary)]" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--ink)]">
                    Rapport avant validation
                  </h3>
                  <p className="text-[11px] text-[var(--subtle)]">
                    Vérifiez les cibles et doublons. Par défaut, tout est enregistré en brouillon.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStagedCourses([]);
                  setStagedJsons([]);
                  setUnpackWarnings([]);
                }}
                className="text-xs font-bold text-[var(--danger)] hover:underline"
              >
                Tout retirer
              </button>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-2 gap-2 text-xs font-mono-num tabular-nums sm:grid-cols-4">
              <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)] px-3 py-2">
                <span className="block text-[10.5px] text-[var(--subtle)]">Cours prêts</span>
                <strong className="text-sm font-bold text-[var(--primary)]">
                  {stagedSummary.coursesCount}
                </strong>
              </div>
              <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)] px-3 py-2">
                <span className="block text-[10.5px] text-[var(--subtle)]">QCM valides</span>
                <strong className="text-sm font-bold text-[var(--success)]">
                  {stagedSummary.validQuestionsCount}
                </strong>
              </div>
              <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)] px-3 py-2">
                <span className="block text-[10.5px] text-[var(--subtle)]">Doublons ignorés</span>
                <strong className="text-sm font-bold text-[var(--gold-ink)] dark:text-[var(--gold)]">
                  {stagedSummary.duplicateCount}
                </strong>
              </div>
              <div className="rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)] px-3 py-2">
                <span className="block text-[10.5px] text-[var(--subtle)]">Invalides</span>
                <strong className="text-sm font-bold text-[var(--danger)]">
                  {stagedSummary.invalidCount}
                </strong>
              </div>
            </div>

            {/* Staged Courses Cards */}
            {stagedCourses.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-[11px] font-bold tracking-wider text-[var(--subtle)] uppercase">
                  Cours détectés ({stagedCourses.length})
                </p>
                <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                  {stagedCourses.map((c) => (
                    <div
                      key={c.id}
                      className="space-y-2 rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)] p-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <FileText className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                          <input
                            type="text"
                            aria-label={`Titre du cours ${c.fileName}`}
                            value={c.title}
                            disabled={c.importAction === 'update_existing' && Boolean(c.matchedLesson)}
                            onChange={(e) => {
                              const nextTitle = e.target.value;
                              setStagedCourses((prev) =>
                                prev.map((item) =>
                                  item.id === c.id ? { ...item, title: nextTitle } : item
                                )
                              );
                            }}
                            className="min-w-0 flex-1 rounded-lg border border-[var(--outline)]/70 bg-[var(--bg)] px-2.5 py-1.5 text-xs font-bold text-[var(--ink)] outline-none focus:border-[var(--primary)] disabled:opacity-70"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setStagedCourses((prev) => prev.filter((item) => item.id !== c.id))
                          }
                          aria-label={`Retirer ${c.fileName}`}
                          className="rounded-lg p-1.5 text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <MatchSourceBadge source={c.matchSource} />
                        <span className="font-semibold uppercase text-[var(--subtle)]">
                          {c.contentType}
                        </span>
                        {c.pageCount ? (
                          <span className="tabular-nums text-[var(--subtle)]">
                            · {c.pageCount} p.
                          </span>
                        ) : null}
                        <span className="tabular-nums text-[var(--subtle)]">
                          · {(c.sizeBytes / 1024).toFixed(0)} Ko
                        </span>
                        <span className="text-[var(--muted)]">· {c.matchReason}</span>
                      </div>

                      {c.matchedLesson && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gold)]/35 bg-[var(--gold-soft)]/50 px-2.5 py-1.5 text-[11px]">
                          <span className="font-semibold text-[var(--gold-ink)] dark:text-[var(--gold)]">
                            Cours existant trouvé : « {c.matchedLesson.title} »
                          </span>
                          <select
                            aria-label={`Action pour ${c.fileName}`}
                            value={c.importAction}
                            onChange={(e) => {
                              const action = e.target.value === 'create' ? 'create' : 'update_existing';
                              setStagedCourses((prev) =>
                                prev.map((item) =>
                                  item.id === c.id ? { ...item, importAction: action } : item
                                )
                              );
                            }}
                            className="rounded-md border border-[var(--outline)] bg-[var(--surface)] px-2 py-1 text-[11px] font-bold text-[var(--ink)]"
                          >
                            <option value="update_existing">Mettre à jour ce cours</option>
                            <option value="create">Créer un doublon / nouveau</option>
                          </select>
                        </div>
                      )}

                      {c.contentExcerpt && (
                        <p className="line-clamp-2 rounded-lg bg-[var(--bg)]/70 px-2.5 py-1.5 text-[11px] italic text-[var(--muted)]">
                          « {c.contentExcerpt} »
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="text-[11px] font-bold text-[var(--ink)]">
                          Module cible :
                        </span>
                        <select
                          aria-label={`Module cible pour ${c.title}`}
                          value={c.matchedModule?.id || ''}
                          onChange={(e) => {
                            const mod = modules.find((m) => m.id === e.target.value) || null;
                            setStagedCourses((prev) =>
                              prev.map((item) =>
                                item.id === c.id
                                  ? {
                                      ...item,
                                      matchedModule: mod,
                                      matchSource: mod ? 'nom' : 'aucun',
                                      matchReason: mod
                                        ? `Choisi manuellement : ${mod.shortTitle || mod.title}`
                                        : 'Aucun module sélectionné',
                                    }
                                  : item
                              )
                            );
                          }}
                          className="min-h-[36px] flex-1 rounded-lg border border-[var(--outline)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)]"
                        >
                          <option value="">— Choisir un module —</option>
                          {modules.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.code} — {m.shortTitle || m.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Staged JSON Question Banks Cards */}
            {stagedJsons.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-[11px] font-bold tracking-wider text-[var(--subtle)] uppercase">
                  Banques d’exercices JSON ({stagedJsons.length})
                </p>
                <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
                  {stagedJsons.map((j) => {
                    const filteredModLessons = j.matchedModule
                      ? lessons.filter((l) => l.moduleId === j.matchedModule?.id)
                      : lessons;
                    const selectValue = j.linkedStagedCourseId
                      ? `staged:${j.linkedStagedCourseId}`
                      : j.matchedLesson?.id || '';

                    return (
                      <div
                        key={j.id}
                        className="space-y-2 rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)] p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <FileJson className="h-4 w-4 shrink-0 text-[var(--gold-ink)] dark:text-[var(--gold)]" />
                            <div className="min-w-0">
                              <p className="truncate font-bold text-[var(--ink)]">{j.fileName}</p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                                <MatchSourceBadge source={j.matchSource} />
                                <span className="font-bold text-[var(--success)] tabular-nums">
                                  {j.validQuestions.length} valide(s)
                                </span>
                                {j.duplicateCount > 0 && (
                                  <span className="font-semibold text-[var(--gold-ink)] tabular-nums">
                                    · {j.duplicateCount} doublon(s)
                                  </span>
                                )}
                                {j.invalidCount > 0 && (
                                  <span className="font-semibold text-[var(--danger)] tabular-nums">
                                    · {j.invalidCount} invalide(s)
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setStagedJsons((prev) => prev.filter((item) => item.id !== j.id))
                            }
                            aria-label={`Retirer ${j.fileName}`}
                            className="rounded-lg p-1.5 text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <p className="text-[11px] text-[var(--muted)]">{j.matchReason}</p>

                        {j.repairedNotes.length > 0 && (
                          <div className="flex items-start gap-1.5 rounded-lg bg-[var(--primary-soft)]/55 px-2.5 py-1.5 text-[11px] text-[var(--primary)]">
                            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{j.repairedNotes.join(' ')}</span>
                          </div>
                        )}

                        {j.answerSkewWarning && (
                          <div className="flex items-start gap-1.5 rounded-lg bg-[var(--warning-soft)] px-2.5 py-1.5 text-[11px] text-[var(--warning)]">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{j.answerSkewWarning}</span>
                          </div>
                        )}

                        {j.duplicateDetails.length > 0 && (
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDupJsonId(expandedDupJsonId === j.id ? null : j.id)
                              }
                              className="text-[11px] font-semibold text-[var(--gold-ink)] hover:underline dark:text-[var(--gold)]"
                            >
                              {expandedDupJsonId === j.id
                                ? 'Masquer les doublons détectés'
                                : `Voir pourquoi ${j.duplicateCount} doublon(s) ont été écartés`}
                            </button>
                            {expandedDupJsonId === j.id && (
                              <div className="mt-1.5 space-y-1 rounded-lg bg-[var(--bg)]/80 p-2 text-[10.5px] text-[var(--muted)]">
                                {j.duplicateDetails.slice(0, 5).map((d, idx) => (
                                  <p key={idx} className="line-clamp-2">
                                    • « {d.prompt} » ≈ « {d.matchedPrompt} »
                                  </p>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {j.validQuestions.length > 0 && (
                          <p className="line-clamp-2 rounded-lg bg-[var(--bg)]/70 px-2.5 py-1.5 text-[11px] italic text-[var(--muted)]">
                            Aperçu : « {j.validQuestions[0].prompt} »
                          </p>
                        )}

                        {j.sampleErrors.length > 0 && (
                          <div className="rounded-lg bg-[var(--danger-soft)] px-2.5 py-1.5 text-[11px] text-[var(--danger)]">
                            {j.sampleErrors.slice(0, 3).map((err, idx) => (
                              <p key={idx}>• {err}</p>
                            ))}
                          </div>
                        )}

                        {/* Editable Module & Lesson Destination Overrides */}
                        <div className="grid grid-cols-1 gap-2 pt-0.5 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-[10.5px] font-bold text-[var(--subtle)]">
                              Module cible
                            </label>
                            <select
                              aria-label={`Module cible pour ${j.fileName}`}
                              value={j.matchedModule?.id || ''}
                              onChange={(e) => {
                                const mod = modules.find((m) => m.id === e.target.value) || null;
                                updateJsonTarget(j.id, mod, null, null);
                              }}
                              className="min-h-[36px] w-full rounded-lg border border-[var(--outline)] bg-[var(--bg)] px-2 text-xs font-medium text-[var(--ink)]"
                            >
                              <option value="">— Auto / défaut —</option>
                              {modules.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.code} — {m.shortTitle || m.title}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="mb-1 block text-[10.5px] font-bold text-[var(--subtle)]">
                              Cours cible
                            </label>
                            <select
                              aria-label={`Cours cible pour ${j.fileName}`}
                              value={selectValue}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val.startsWith('staged:')) {
                                  const scId = val.slice(7);
                                  const sc = stagedCourses.find((c) => c.id === scId) || null;
                                  updateJsonTarget(j.id, sc?.matchedModule || j.matchedModule, null, sc);
                                  return;
                                }
                                const les = lessons.find((l) => l.id === val) || null;
                                const mod = les
                                  ? modules.find((m) => m.id === les.moduleId) || j.matchedModule
                                  : j.matchedModule;
                                updateJsonTarget(j.id, mod, les, null);
                              }}
                              className="min-h-[36px] w-full rounded-lg border border-[var(--outline)] bg-[var(--bg)] px-2 text-xs font-medium text-[var(--ink)]"
                            >
                              <option value="">— Selon le JSON —</option>
                              {stagedCourses.length > 0 && (
                                <optgroup label="Nouveaux cours de ce lot">
                                  {stagedCourses.map((sc) => (
                                    <option key={sc.id} value={`staged:${sc.id}`}>
                                      [Lot] {sc.title}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {filteredModLessons.length > 0 && (
                                <optgroup label="Cours existants">
                                  {filteredModLessons.map((l) => (
                                    <option key={l.id} value={l.id}>
                                      {l.title}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setConfirmPublishStaged(true)}
              disabled={
                busy ||
                (stagedSummary.coursesCount === 0 && stagedSummary.validQuestionsCount === 0)
              }
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)] transition active:scale-[0.99] disabled:opacity-55"
            >
              {busy ? (
                <TriSpinLoader size={17} />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span>
                {busy
                  ? 'Importation en cours…'
                  : `Valider l’import (${stagedSummary.coursesCount} cours · ${stagedSummary.validQuestionsCount} QCM)`}
              </span>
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
          <span>Classer et ajouter en brouillon</span>
        </button>
      </section>

      {/* JSON Question Bank Paste Importer (stages directly into Rapport avant validation!) */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileJson className="h-5 w-5 text-[var(--primary)]" />
            <h2 className="font-display text-base font-bold text-[var(--ink)]">
              Coller un lot JSON QCU/QCM
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setJsonInput(SAMPLE_JSON)}
            className="whitespace-nowrap text-xs font-semibold text-[var(--primary)] hover:underline"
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
            <option value="">— Détection automatique —</option>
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
            <option value="">— Leçon selon le JSON —</option>
            {selectedModuleLessons.map((l) => (
              <option key={l.id} value={l.id}>
                {l.title}
              </option>
            ))}
          </select>
        </div>

        <textarea
          rows={7}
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
            onClick={handleAnalyzePastedJson}
            disabled={busy}
            className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-5 text-sm font-bold text-[var(--on-primary)] transition hover:opacity-92 disabled:opacity-60"
          >
            <FileSearch className="h-4 w-4" />
            <span>Analyser & préparer le rapport</span>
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
        open={confirmPublishStaged}
        title={importAsDraft ? 'Enregistrer en brouillon ?' : 'Publier directement aux étudiants ?'}
        description={
          <div className="space-y-3">
            <p>
              Vous allez importer{' '}
              <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
                {stagedSummary.coursesCount} cours et {stagedSummary.validQuestionsCount} QCM/QCU
              </strong>{' '}
              ({stagedSummary.duplicateCount} doublon(s) ignorés).
            </p>
            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)] p-2.5 text-xs">
              <input
                type="checkbox"
                checked={importAsDraft}
                onChange={(e) => setImportAsDraft(e.target.checked)}
                className="mt-0.5 accent-[var(--primary)]"
              />
              <span>
                <strong className="font-semibold text-[var(--ink)]">
                  Importer en brouillon (recommandé)
                </strong>
                <span className="block text-[11px] text-[var(--subtle)]">
                  Reste invisible pour les étudiants jusqu’à votre publication dans Gérer → Qualité.
                </span>
              </span>
            </label>
          </div>
        }
        safeLabel="Vérifier encore"
        confirmLabel={importAsDraft ? 'Enregistrer en brouillon' : 'Publier maintenant'}
        intent="primary"
        onCancel={() => setConfirmPublishStaged(false)}
        onConfirm={() => void executePublishStagedFiles()}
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
