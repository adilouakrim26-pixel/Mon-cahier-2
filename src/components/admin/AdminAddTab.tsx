import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileJson,
  FileText,
  FolderPlus,
  GraduationCap,
  Link2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CourseModule, ExamDef, Lesson, Question } from '../../types';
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
} from '../../lib/smartClassifier';
import { ConfirmDialog } from '../ConfirmDialog';
import { TriSpinLoader } from '../MicroMotions';
import { AdminExamsTab } from './AdminExamsTab';

interface AdminAddTabProps {
  adminUid: string;
  adminEmail: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  exams: ExamDef[];
  onRefreshData: () => Promise<void>;
}

export const AdminAddTab: React.FC<AdminAddTabProps> = ({
  adminUid,
  adminEmail,
  modules,
  lessons,
  questions,
  exams,
  onRefreshData,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [defaultModuleId, setDefaultModuleId] = useState(modules[0]?.id || '');
  const [analyzing, setAnalyzing] = useState(false);
  const [busy, setBusy] = useState(false);

  const [stagedCourses, setStagedCourses] = useState<ClassifiedCourseFile[]>([]);
  const [stagedJsons, setStagedJsons] = useState<ClassifiedJsonFile[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  // Publish directly or keep as draft (default: direct publish with simple toggle for quick workflow)
  const [publishDirectly, setPublishDirectly] = useState(true);

  // Secondary options
  const [showDrive, setShowDrive] = useState(false);
  const [driveTitle, setDriveTitle] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [driveModuleId, setDriveModuleId] = useState(modules[0]?.id || '');

  const [showJsonPaste, setShowJsonPaste] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [jsonTargetLessonId, setJsonTargetLessonId] = useState('');

  const [showExams, setShowExams] = useState(false);
  const [confirmSeed, setConfirmSeed] = useState(false);

  const [errors, setErrors] = useState<string[]>([]);
  const [doneBanner, setDoneBanner] = useState<string | null>(null);

  const actor = useMemo(
    () => ({ uid: adminUid || adminEmail, email: adminEmail }),
    [adminUid, adminEmail]
  );

  const totalQuestionsReady = useMemo(
    () => stagedJsons.reduce((acc, j) => acc + j.validQuestions.length, 0),
    [stagedJsons]
  );
  const hasReadyItems = stagedCourses.length > 0 || stagedJsons.length > 0;

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setAnalyzing(true);
    setErrors([]);
    setDoneBanner(null);
    try {
      const res = await unpackAndClassifyFiles(files, modules, lessons, questions);
      setStagedCourses((prev) => [...prev, ...res.courses]);
      setStagedJsons((prev) => [...prev, ...res.jsons]);
      setWarnings(res.warnings);
    } finally {
      setAnalyzing(false);
      e.target.value = '';
    }
  };

  const handleAddPastedJson = () => {
    setErrors([]);
    const trimmed = jsonInput.trim();
    if (!trimmed) {
      setErrors(['Collez les exercices avant d’ajouter.']);
      return;
    }
    const targetLesson = lessons.find((l) => l.id === jsonTargetLessonId) || undefined;
    const targetMod = targetLesson
      ? modules.find((m) => m.id === targetLesson.moduleId) || undefined
      : modules.find((m) => m.id === defaultModuleId) || undefined;

    const analyzed = analyzeJsonQuestionBank({
      id: `pasted_${Date.now()}`,
      fileName: targetLesson ? `${targetLesson.title}.json` : 'Exercices.json',
      sizeBytes: new TextEncoder().encode(trimmed).byteLength,
      rawText: trimmed,
      existingQuestions: questions,
      modules,
      lessons,
      stagedCourses,
      overrideModule: targetMod || null,
      overrideLesson: targetLesson || null,
    });

    if (analyzed.totalQuestions === 0 && analyzed.invalidCount > 0) {
      setErrors(analyzed.sampleErrors);
      return;
    }
    setStagedJsons((prev) => [...prev, analyzed]);
    setJsonInput('');
    setShowJsonPaste(false);
  };

  const handleUpdateJsonTarget = (
    jsonId: string,
    nextMod: CourseModule | null | undefined,
    nextLes: Lesson | null | undefined,
    nextStaged?: ClassifiedCourseFile | null
  ) => {
    setStagedJsons((prev) =>
      prev.map((item) => {
        if (item.id !== jsonId) return item;
        return analyzeJsonQuestionBank({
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
          overrideStagedCourse: nextStaged,
        });
      })
    );
  };

  const handleSaveAll = async () => {
    if (!hasReadyItems) return;
    setBusy(true);
    setErrors([]);
    setDoneBanner(null);

    const visibility: 'public' | 'draft' = publishDirectly ? 'public' : 'draft';
    let savedCourses = 0;
    let savedQuestions = 0;

    try {
      const stagedMap = new Map<
        string,
        { lessonId: string; lessonTitle: string; moduleId: string; moduleTitle: string }
      >();

      for (const c of stagedCourses) {
        const mod = c.matchedModule || modules.find((m) => m.id === defaultModuleId) || modules[0];
        if (!mod) continue;
        const isUpdating = Boolean(c.importAction === 'update_existing' && c.matchedLesson);
        const lessonTitle =
          isUpdating && c.matchedLesson
            ? c.matchedLesson.title
            : c.title.trim() || c.fileName;

        const savedId = await uploadCourseLesson({
          moduleId: mod.id,
          moduleTitle: mod.title,
          title: lessonTitle,
          fileName: c.fileName,
          contentType: c.contentType,
          summaryText: c.summaryText,
          pdfBytes: c.pdfBytes,
          pageCount: c.pageCount,
          createdByUid: adminUid || adminEmail,
          visibility,
          existingLessonId: isUpdating ? c.matchedLesson?.id : undefined,
        });

        stagedMap.set(c.id, {
          lessonId: savedId,
          lessonTitle,
          moduleId: mod.id,
          moduleTitle: mod.title,
        });
        savedCourses += 1;
      }

      const seenPrompts = new Set<string>();
      const acceptedQuestions: ValidatedQuestionInput[] = [];
      for (const jf of stagedJsons) {
        const linked = jf.linkedStagedCourseId ? stagedMap.get(jf.linkedStagedCourseId) : undefined;
        for (const q of jf.validQuestions) {
          const fp = q.prompt.toLowerCase().replace(/\s+/g, ' ').trim();
          if (seenPrompts.has(fp)) continue;
          seenPrompts.add(fp);
          acceptedQuestions.push(
            linked
              ? {
                  ...q,
                  moduleId: linked.moduleId,
                  moduleTitle: linked.moduleTitle,
                  lessonId: linked.lessonId,
                  lessonTitle: linked.lessonTitle,
                }
              : q
          );
        }
      }

      if (acceptedQuestions.length > 0) {
        const uploaded = await importQuestionsBatch(acceptedQuestions, adminUid || adminEmail, {
          visibility,
        });
        savedQuestions = uploaded.count;
      }

      void logAdminAction(actor, {
        action: publishDirectly ? 'admin_add_publish' : 'admin_add_draft',
        entityType: 'questions_batch',
        summary: `${savedCourses} cours et ${savedQuestions} exercice(s) ajoutés.`,
      });

      setStagedCourses([]);
      setStagedJsons([]);
      setWarnings([]);
      setDoneBanner(
        publishDirectly
          ? `En ligne : ${savedCourses} cours et ${savedQuestions} exercice(s) ajoutés.`
          : `Enregistré en attente : ${savedCourses} cours et ${savedQuestions} exercice(s).`
      );
      await onRefreshData();
    } catch (err) {
      setErrors([formatFriendlyFirestoreError(err)]);
    } finally {
      setBusy(false);
    }
  };

  const handleAddDriveLink = async () => {
    setErrors([]);
    setDoneBanner(null);
    const cleanTitle = driveTitle.trim();
    const cleanUrl = driveUrl.trim();
    if (!cleanTitle) {
      setErrors(['Donnez un nom au cours.']);
      return;
    }
    if (!isValidGoogleDriveUrl(cleanUrl)) {
      setErrors(['Le lien Google Drive doit commencer par https://drive.google.com/...']);
      return;
    }
    const mod =
      modules.find((m) => m.id === driveModuleId) ||
      smartClassifyModule(cleanTitle, modules) ||
      modules[0];
    if (!mod) {
      setErrors(['Ajoutez d’abord les modules.']);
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
        visibility: publishDirectly ? 'public' : 'draft',
      });
      setDriveTitle('');
      setDriveUrl('');
      setShowDrive(false);
      setDoneBanner(`Cours « ${cleanTitle.replace(/\.pdf$/i, '')} » ajouté dans ${mod.shortTitle || mod.title}.`);
      await onRefreshData();
    } catch (err) {
      setErrors([formatFriendlyFirestoreError(err)]);
    } finally {
      setBusy(false);
    }
  };

  const executeSeedModules = async () => {
    setConfirmSeed(false);
    setBusy(true);
    try {
      const count = await seedDefaultModules(adminUid || adminEmail);
      setDoneBanner(`${count} modules ajoutés.`);
      await onRefreshData();
    } catch (err) {
      setErrors([formatFriendlyFirestoreError(err)]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {doneBanner && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--success)]/40 bg-[var(--success-soft)] px-4 py-3 text-xs font-bold text-[var(--success)]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{doneBanner}</span>
          </div>
          <button type="button" onClick={() => setDoneBanner(null)} aria-label="Fermer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {errors.length > 0 && (
        <div className="space-y-1 rounded-2xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger)]">
          <div className="flex items-center gap-1.5 font-bold">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>Vérification nécessaire</span>
          </div>
          {errors.map((err, i) => (
            <p key={i}>• {err}</p>
          ))}
        </div>
      )}

      {/* 1. Primary Upload Card */}
      <section className="liquid-sheet rounded-[26px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--ink)] sm:text-lg">
              Ajouter des cours ou exercices
            </h2>
            <p className="text-xs text-[var(--subtle)]">
              Déposez vos PDF, résumés, fichiers ZIP ou exercices JSON.
            </p>
          </div>
          {modules.length === 0 && (
            <button
              type="button"
              onClick={() => setConfirmSeed(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--gold-soft)] px-3 text-xs font-bold text-[var(--gold-ink)]"
            >
              <FolderPlus className="h-4 w-4" />
              <span>Créer les modules</span>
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
          className="mt-4 flex min-h-[84px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-[var(--primary)]/45 bg-[var(--primary-soft)]/45 px-5 py-4 text-center transition hover:bg-[var(--primary-soft)]/70 disabled:opacity-60"
        >
          {analyzing ? (
            <TriSpinLoader size={20} className="text-[var(--primary)]" />
          ) : (
            <Upload className="h-5 w-5 text-[var(--primary)]" />
          )}
          <span className="text-sm font-bold text-[var(--primary)]">
            {analyzing ? 'Lecture des fichiers…' : 'Choisir des fichiers (PDF, ZIP, JSON)'}
          </span>
          <span className="text-[11px] text-[var(--muted)]">
            Classement automatique dans le bon module
          </span>
        </button>

        {warnings.length > 0 && (
          <div className="mt-3 rounded-2xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning)]">
            {warnings.map((w, i) => (
              <p key={i}>• {w}</p>
            ))}
          </div>
        )}

        {/* Ready-to-save list */}
        {hasReadyItems && (
          <div className="mt-4 space-y-3 border-t border-[var(--outline-soft)] pt-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[var(--ink)]">
                Prêt à ajouter : {stagedCourses.length} cours · {totalQuestionsReady} exercice(s)
              </p>
              <button
                type="button"
                onClick={() => {
                  setStagedCourses([]);
                  setStagedJsons([]);
                  setWarnings([]);
                }}
                className="text-xs font-bold text-[var(--danger)] hover:underline"
              >
                Vider
              </button>
            </div>

            <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
              {stagedCourses.map((c) => (
                <div key={c.id} className="liquid-group space-y-2 rounded-2xl p-3 text-xs">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                    <input
                      type="text"
                      value={c.title}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStagedCourses((prev) =>
                          prev.map((item) => (item.id === c.id ? { ...item, title: val } : item))
                        );
                      }}
                      className="min-w-0 flex-1 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-bold text-[var(--ink)] outline-none focus:border-[var(--primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => setStagedCourses((prev) => prev.filter((i) => i.id !== c.id))}
                      aria-label="Retirer"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-[var(--bg)] px-2 py-1 text-[11px] font-semibold text-[var(--muted)]">
                      {c.contentType.toUpperCase()}
                      {c.pageCount ? ` · ${c.pageCount} p.` : ''}
                    </span>

                    <select
                      aria-label="Module cible"
                      value={c.matchedModule?.id || defaultModuleId || ''}
                      onChange={(e) => {
                        const mod = modules.find((m) => m.id === e.target.value) || null;
                        setStagedCourses((prev) =>
                          prev.map((item) =>
                            item.id === c.id ? { ...item, matchedModule: mod } : item
                          )
                        );
                      }}
                      className="min-h-[36px] flex-1 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)]"
                    >
                      {modules.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.shortTitle || m.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}

              {stagedJsons.map((j) => {
                const modLessons = j.matchedModule
                  ? lessons.filter((l) => l.moduleId === j.matchedModule?.id)
                  : lessons;
                const selectVal = j.linkedStagedCourseId
                  ? `staged:${j.linkedStagedCourseId}`
                  : j.matchedLesson?.id || '';

                return (
                  <div key={j.id} className="liquid-group space-y-2 rounded-2xl p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <FileJson className="h-4 w-4 shrink-0 text-[var(--gold-ink)] dark:text-[var(--gold)]" />
                        <div className="min-w-0">
                          <p className="truncate font-bold text-[var(--ink)]">{j.fileName}</p>
                          <p className="text-[11px] text-[var(--success)] font-semibold">
                            {j.validQuestions.length} exercice(s) prêt(s)
                            {j.duplicateCount > 0 ? ` · ${j.duplicateCount} doublon(s) ignorés` : ''}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStagedJsons((prev) => prev.filter((i) => i.id !== j.id))}
                        aria-label="Retirer"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <select
                        aria-label="Module"
                        value={j.matchedModule?.id || ''}
                        onChange={(e) => {
                          const mod = modules.find((m) => m.id === e.target.value) || null;
                          handleUpdateJsonTarget(j.id, mod, null, null);
                        }}
                        className="min-h-[38px] rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)]"
                      >
                        <option value="">Module automatique</option>
                        {modules.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.shortTitle || m.title}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Cours"
                        value={selectVal}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v.startsWith('staged:')) {
                            const sc = stagedCourses.find((c) => c.id === v.slice(7)) || null;
                            handleUpdateJsonTarget(
                              j.id,
                              sc?.matchedModule || j.matchedModule,
                              null,
                              sc
                            );
                            return;
                          }
                          const les = lessons.find((l) => l.id === v) || null;
                          const mod = les
                            ? modules.find((m) => m.id === les.moduleId) || j.matchedModule
                            : j.matchedModule;
                          handleUpdateJsonTarget(j.id, mod, les, null);
                        }}
                        className="min-h-[38px] rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)]"
                      >
                        <option value="">Associer à un cours…</option>
                        {stagedCourses.map((sc) => (
                          <option key={sc.id} value={`staged:${sc.id}`}>
                            [Nouveau] {sc.title}
                          </option>
                        ))}
                        {modLessons.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Publish Mode Switch */}
            <label className="liquid-group flex cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs">
              <div>
                <p className="font-bold text-[var(--ink)]">Visible tout de suite pour les étudiants</p>
                <p className="text-[11px] text-[var(--subtle)]">
                  Désactivez si vous souhaitez garder en attente avant publication.
                </p>
              </div>
              <input
                type="checkbox"
                checked={publishDirectly}
                onChange={(e) => setPublishDirectly(e.target.checked)}
                className="h-4 w-4 accent-[var(--primary)]"
              />
            </label>

            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={busy}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-5 text-sm font-bold text-[var(--on-primary)] transition active:scale-[0.98] disabled:opacity-55"
            >
              {busy ? <TriSpinLoader size={16} /> : <CheckCircle2 className="h-4 w-4" />}
              <span>
                {busy
                  ? 'Enregistrement…'
                  : publishDirectly
                  ? 'Mettre en ligne maintenant'
                  : 'Enregistrer en attente'}
              </span>
            </button>
          </div>
        )}
      </section>

      {/* 2. Quick Google Drive Link Accordion */}
      <section className="liquid-sheet rounded-[24px]">
        <button
          type="button"
          onClick={() => setShowDrive((v) => !v)}
          className="flex min-h-[56px] w-full items-center justify-between gap-3 px-5 py-3 text-left"
        >
          <div className="flex items-center gap-3">
            <Link2 className="h-4.5 w-4.5 text-[var(--primary)]" />
            <div>
              <p className="text-sm font-bold text-[var(--ink)]">Lien Google Drive</p>
              <p className="text-[11px] text-[var(--subtle)]">Ajouter un PDF via son lien</p>
            </div>
          </div>
          {showDrive ? (
            <ChevronUp className="h-4 w-4 text-[var(--muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--muted)]" />
          )}
        </button>

        {showDrive && (
          <div className="space-y-3 border-t border-[var(--outline-soft)] p-5 pt-4">
            <input
              type="text"
              value={driveTitle}
              onChange={(e) => setDriveTitle(e.target.value)}
              placeholder="Nom du cours (ex : Système nerveux)"
              className="min-h-[44px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
            />
            <input
              type="url"
              value={driveUrl}
              onChange={(e) => setDriveUrl(e.target.value)}
              placeholder="https://drive.google.com/file/d/..."
              className="min-h-[44px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
            />
            <select
              aria-label="Module"
              value={driveModuleId}
              onChange={(e) => setDriveModuleId(e.target.value)}
              className="min-h-[44px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)] px-3.5 text-sm text-[var(--ink)]"
            >
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.shortTitle || m.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAddDriveLink()}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)]"
            >
              <Link2 className="h-4 w-4" />
              <span>Ajouter ce cours</span>
            </button>
          </div>
        )}
      </section>

      {/* 3. Paste JSON Accordion */}
      <section className="liquid-sheet rounded-[24px]">
        <button
          type="button"
          onClick={() => setShowJsonPaste((v) => !v)}
          className="flex min-h-[56px] w-full items-center justify-between gap-3 px-5 py-3 text-left"
        >
          <div className="flex items-center gap-3">
            <FileJson className="h-4.5 w-4.5 text-[var(--gold-ink)] dark:text-[var(--gold)]" />
            <div>
              <p className="text-sm font-bold text-[var(--ink)]">Coller des exercices (JSON)</p>
              <p className="text-[11px] text-[var(--subtle)]">Ajouter un lot directement par texte</p>
            </div>
          </div>
          {showJsonPaste ? (
            <ChevronUp className="h-4 w-4 text-[var(--muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--muted)]" />
          )}
        </button>

        {showJsonPaste && (
          <div className="space-y-3 border-t border-[var(--outline-soft)] p-5 pt-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <select
                aria-label="Module par défaut"
                value={defaultModuleId}
                onChange={(e) => {
                  setDefaultModuleId(e.target.value);
                  setJsonTargetLessonId('');
                }}
                className="min-h-[42px] rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)]"
              >
                <option value="">Module automatique</option>
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.shortTitle || m.title}
                  </option>
                ))}
              </select>

              <select
                aria-label="Cours cible"
                value={jsonTargetLessonId}
                onChange={(e) => setJsonTargetLessonId(e.target.value)}
                className="min-h-[42px] rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)]"
              >
                <option value="">Cours automatique</option>
                {lessons
                  .filter((l) => !defaultModuleId || l.moduleId === defaultModuleId)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
              </select>
            </div>

            <textarea
              rows={5}
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder='[{"questionType":"QCU","prompt":"...","options":["A","B","C","D"],"correctIndices":[0],"explanation":"..."}]'
              className="w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)] p-3 font-mono-num text-xs text-[var(--ink)] outline-none focus:border-[var(--primary)]"
            />
            <button
              type="button"
              onClick={handleAddPastedJson}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)]"
            >
              <span>Préparer ce lot</span>
            </button>
          </div>
        )}
      </section>

      {/* 4. Collapsible Mock Exam Creator */}
      <section className="liquid-sheet rounded-[24px]">
        <button
          type="button"
          onClick={() => setShowExams((v) => !v)}
          className="flex min-h-[56px] w-full items-center justify-between gap-3 px-5 py-3 text-left"
        >
          <div className="flex items-center gap-3">
            <GraduationCap className="h-4.5 w-4.5 text-[var(--primary)]" />
            <div>
              <p className="text-sm font-bold text-[var(--ink)]">
                Examens blancs ({exams.length})
              </p>
              <p className="text-[11px] text-[var(--subtle)]">Créer ou retirer un examen</p>
            </div>
          </div>
          {showExams ? (
            <ChevronUp className="h-4 w-4 text-[var(--muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--muted)]" />
          )}
        </button>

        {showExams && (
          <div className="border-t border-[var(--outline-soft)] p-4">
            <AdminExamsTab
              adminUid={adminUid}
              adminEmail={adminEmail}
              modules={modules}
              lessons={lessons}
              questions={questions}
              exams={exams}
              onRefreshData={onRefreshData}
            />
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmSeed}
        title="Créer les 7 modules par défaut ?"
        description={<p>Les modules de base seront ajoutés sans toucher à vos cours existants.</p>}
        safeLabel="Annuler"
        confirmLabel="Créer"
        intent="primary"
        onCancel={() => setConfirmSeed(false)}
        onConfirm={() => void executeSeedModules()}
      />
    </div>
  );
};
