import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Edit3,
  Eye,
  EyeOff,
  Flag,
  FolderOpen,
  GripVertical,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { CourseModule, Lesson, Question } from '../../types';
import {
  deleteAllQuestions,
  deletePublishedQuestion,
  fetchAppUpdateConfig,
  isValidHttpsUrl,
  renameLessonTitle,
  saveAppUpdateConfig,
  saveLessonsOrder,
  saveModulesOrder,
  updateLessonModule,
  updatePublishedQuestion,
  type AppUpdateConfig,
} from '../../lib/adminOps';
import {
  logAdminAction,
  softDeleteLessonWithTrash,
  softDeleteModuleQuestionsWithTrash,
} from '../../lib/securityOps';
import {
  deleteQuestionReport,
  fetchQuestionReports,
  REPORT_REASON_LABELS,
  updateQuestionReportStatus,
  type QuestionReportRecord,
} from '../../lib/contentAudit';
import { formatFriendlyFirestoreError } from '../../lib/firebase';
import { sortLessonsIntelligently } from '../../lib/moduleMeta';
import { indexToLetter } from '../../lib/sanitize';
import { useLongPressReorder } from '../../hooks/useLongPressReorder';
import { ConfirmDialog } from '../ConfirmDialog';
import { RenameDialog } from '../AdminQuickModals';
import { ModuleArtwork } from '../ModuleArtwork';
import { AdminSecurityPanel } from './AdminSecurityPanel';

interface AdminManageTabProps {
  adminUid: string;
  adminEmail: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  isOnline: boolean;
  onRefreshData: () => Promise<void>;
}

export const AdminManageTab: React.FC<AdminManageTabProps> = ({
  adminUid,
  adminEmail,
  modules,
  lessons,
  questions,
  onRefreshData,
}) => {
  const actor = useMemo(
    () => ({ uid: adminUid, email: adminEmail }),
    [adminUid, adminEmail]
  );

  // 3-step visual drill-down: Modules -> Lessons -> Questions
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null);
  const [inspectingLessonId, setInspectingLessonId] = useState<string | null>(null);
  const [inspectOrphans, setInspectOrphans] = useState(false);

  const [questionSearch, setQuestionSearch] = useState('');
  const [questionTypeFilter, setQuestionTypeFilter] = useState<'all' | 'QCU' | 'QCM'>('all');

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Lesson modals
  const [lessonToRename, setLessonToRename] = useState<Lesson | null>(null);
  const [lessonToDelete, setLessonToDelete] = useState<Lesson | null>(null);

  // Question editor & delete confirm
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editPrompt, setEditPrompt] = useState('');
  const [editOptions, setEditOptions] = useState<string[]>([]);
  const [editCorrectIndices, setEditCorrectIndices] = useState<number[]>([]);
  const [editExplanation, setEditExplanation] = useState('');
  const [editTargetLessonId, setEditTargetLessonId] = useState('');
  const [questionToDelete, setQuestionToDelete] = useState<Question | null>(null);

  // Advanced tools (collapsed by default)
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [reports, setReports] = useState<QuestionReportRecord[] | null>(null);
  const [updateCfg, setUpdateCfg] = useState<AppUpdateConfig | null>(null);
  const [moduleToWipe, setModuleToWipe] = useState<CourseModule | null>(null);
  const [wipeAllStep, setWipeAllStep] = useState<0 | 1 | 2>(0);
  const [securityRefreshKey, setSecurityRefreshKey] = useState(0);

  const [optimisticModuleIds, setOptimisticModuleIds] = useState<string[] | null>(null);
  const [optimisticLessonIds, setOptimisticLessonIds] = useState<{
    moduleId: string;
    ids: string[];
  } | null>(null);

  useEffect(() => {
    setOptimisticModuleIds(null);
  }, [modules]);

  useEffect(() => {
    setOptimisticLessonIds(null);
  }, [lessons, selectedModuleId]);

  const orderedModules = useMemo(() => {
    if (!optimisticModuleIds) return modules;
    const rank = new Map(optimisticModuleIds.map((id, i) => [id, i]));
    return modules.slice().sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999));
  }, [modules, optimisticModuleIds]);

  const selectedModule = useMemo(
    () => orderedModules.find((m) => m.id === selectedModuleId) || null,
    [orderedModules, selectedModuleId]
  );

  const inspectingLesson = useMemo(
    () => lessons.find((l) => l.id === inspectingLessonId) || null,
    [lessons, inspectingLessonId]
  );

  const questionCountByLesson = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of questions) {
      if (q.lessonId) map.set(q.lessonId, (map.get(q.lessonId) || 0) + 1);
    }
    return map;
  }, [questions]);

  const moduleStats = useMemo(() => {
    return orderedModules.map((mod) => {
      const modLessons = lessons.filter((l) => l.moduleId === mod.id);
      const lessonIdSet = new Set(modLessons.map((l) => l.id));
      const modQuestions = questions.filter((q) => q.moduleId === mod.id);
      const orphanCount = modQuestions.filter(
        (q) => !q.lessonId || !lessonIdSet.has(q.lessonId)
      ).length;
      return {
        id: mod.id,
        module: mod,
        lessonsCount: modLessons.length,
        questionsCount: modQuestions.length,
        orphanCount,
      };
    });
  }, [orderedModules, lessons, questions]);

  const moduleLessons = useMemo(() => {
    if (!selectedModuleId) return [];
    const base = sortLessonsIntelligently(
      lessons
        .filter((l) => l.moduleId === selectedModuleId)
        .slice()
        .sort((a, b) => {
          const sa = typeof a.sortOrder === 'number' ? a.sortOrder : Number.MAX_SAFE_INTEGER;
          const sb = typeof b.sortOrder === 'number' ? b.sortOrder : Number.MAX_SAFE_INTEGER;
          if (sa !== sb) return sa - sb;
          return a.title.localeCompare(b.title, 'fr');
        }),
      selectedModule
    );
    if (optimisticLessonIds && optimisticLessonIds.moduleId === selectedModuleId) {
      const rank = new Map(optimisticLessonIds.ids.map((id, i) => [id, i]));
      return base.slice().sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999));
    }
    return base;
  }, [lessons, selectedModuleId, selectedModule, optimisticLessonIds]);

  const handleReorderModules = async (orderedIds: string[]) => {
    setOptimisticModuleIds(orderedIds);
    setNotice(null);
    try {
      await saveModulesOrder(orderedIds);
      setNotice({ type: 'ok', text: 'Ordre des modules enregistré.' });
      await onRefreshData();
    } catch (err) {
      setOptimisticModuleIds(null);
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    }
  };

  const handleReorderLessons = async (orderedIds: string[]) => {
    if (!selectedModuleId) return;
    setOptimisticLessonIds({ moduleId: selectedModuleId, ids: orderedIds });
    setNotice(null);
    try {
      await saveLessonsOrder(orderedIds);
      setNotice({ type: 'ok', text: 'Ordre des cours enregistré.' });
      await onRefreshData();
    } catch (err) {
      setOptimisticLessonIds(null);
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    }
  };

  const modulesReorder = useLongPressReorder({
    items: moduleStats,
    disabled: Boolean(selectedModule) || busy,
    onCommitOrder: (orderedIds) => {
      void handleReorderModules(orderedIds);
    },
  });

  const lessonsReorder = useLongPressReorder({
    items: moduleLessons,
    disabled: !selectedModule || Boolean(inspectingLesson || inspectOrphans) || busy,
    onCommitOrder: (orderedIds) => {
      void handleReorderLessons(orderedIds);
    },
  });

  const moduleOrphanQuestions = useMemo(() => {
    if (!selectedModuleId) return [];
    const lessonIdSet = new Set(moduleLessons.map((l) => l.id));
    return questions.filter(
      (q) => q.moduleId === selectedModuleId && (!q.lessonId || !lessonIdSet.has(q.lessonId))
    );
  }, [questions, selectedModuleId, moduleLessons]);

  const inspectedQuestions = useMemo(() => {
    const base = inspectOrphans
      ? moduleOrphanQuestions
      : inspectingLessonId
      ? questions.filter((q) => q.lessonId === inspectingLessonId)
      : [];

    const searchLower = questionSearch.trim().toLowerCase();
    return base.filter((q) => {
      if (questionTypeFilter !== 'all' && q.questionType !== questionTypeFilter) return false;
      if (!searchLower) return true;
      return (
        q.prompt.toLowerCase().includes(searchLower) ||
        q.options.some((o) => o.toLowerCase().includes(searchLower))
      );
    });
  }, [
    inspectOrphans,
    moduleOrphanQuestions,
    inspectingLessonId,
    questions,
    questionSearch,
    questionTypeFilter,
  ]);

  const handleToggleAdvanced = async () => {
    const next = !showAdvanced;
    setShowAdvanced(next);
    if (next && reports === null) {
      const [repRes, updRes] = await Promise.allSettled([
        fetchQuestionReports(30),
        fetchAppUpdateConfig(),
      ]);
      if (repRes.status === 'fulfilled') setReports(repRes.value);
      if (updRes.status === 'fulfilled') setUpdateCfg(updRes.value);
    }
  };

  const handleMoveLesson = async (lesson: Lesson, nextModId: string) => {
    const targetMod = modules.find((m) => m.id === nextModId);
    if (!targetMod || targetMod.id === lesson.moduleId) return;
    setBusy(true);
    setNotice(null);
    try {
      await updateLessonModule(lesson.id, targetMod.id, targetMod.title);
      void logAdminAction(actor, {
        action: 'move_lesson',
        entityType: 'lesson',
        entityId: lesson.id,
        summary: `Cours « ${lesson.title} » déplacé vers ${targetMod.shortTitle || targetMod.title}.`,
      });
      setNotice({
        type: 'ok',
        text: `« ${lesson.title} » déplacé vers ${targetMod.shortTitle || targetMod.title}.`,
      });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleRenameLesson = async (nextTitle: string) => {
    if (!lessonToRename) return;
    const target = lessonToRename;
    setBusy(true);
    setNotice(null);
    try {
      await renameLessonTitle(target.id, nextTitle);
      setLessonToRename(null);
      setNotice({ type: 'ok', text: `Cours renommé en « ${nextTitle} ».` });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const executeDeleteLesson = async () => {
    if (!lessonToDelete) return;
    const target = lessonToDelete;
    setLessonToDelete(null);
    setBusy(true);
    setNotice(null);
    try {
      await softDeleteLessonWithTrash(target.id, target.title, actor);
      if (inspectingLessonId === target.id) setInspectingLessonId(null);
      setNotice({ type: 'ok', text: `Cours « ${target.title} » supprimé.` });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const openQuestionEditor = (q: Question) => {
    setEditingQuestionId(q.id);
    setEditPrompt(q.prompt);
    setEditOptions([...q.options]);
    setEditCorrectIndices([...q.correctIndices]);
    setEditExplanation(q.explanation || '');
    setEditTargetLessonId(q.lessonId || '');
  };

  const saveQuestionEdit = async (q: Question) => {
    const cleanPrompt = editPrompt.trim();
    if (cleanPrompt.length < 4 || editCorrectIndices.length === 0) {
      setNotice({ type: 'err', text: 'Énoncé et au moins une bonne réponse requis.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const targetLesson = editTargetLessonId
        ? lessons.find((l) => l.id === editTargetLessonId)
        : undefined;
      const targetModule = targetLesson
        ? modules.find((m) => m.id === targetLesson.moduleId)
        : modules.find((m) => m.id === q.moduleId);

      await updatePublishedQuestion(q.id, {
        prompt: cleanPrompt,
        options: editOptions,
        correctIndices: editCorrectIndices,
        explanation: editExplanation,
        moduleId: targetModule?.id || q.moduleId,
        moduleTitle: targetModule?.title || q.moduleTitle || '',
        lessonId: targetLesson ? targetLesson.id : '',
        lessonTitle: targetLesson ? targetLesson.title : '',
      });
      setEditingQuestionId(null);
      setNotice({ type: 'ok', text: 'Exercice mis à jour.' });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleQuickReassignQuestion = async (q: Question, nextLessonId: string) => {
    const targetLesson = lessons.find((l) => l.id === nextLessonId);
    if (!targetLesson) return;
    const targetMod = modules.find((m) => m.id === targetLesson.moduleId);
    setBusy(true);
    setNotice(null);
    try {
      await updatePublishedQuestion(q.id, {
        moduleId: targetMod?.id || targetLesson.moduleId,
        moduleTitle: targetMod?.title || targetLesson.moduleTitle || '',
        lessonId: targetLesson.id,
        lessonTitle: targetLesson.title,
      });
      setNotice({
        type: 'ok',
        text: `Exercice rattaché à « ${targetLesson.title} ».`,
      });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const executeDeleteQuestion = async () => {
    if (!questionToDelete) return;
    const target = questionToDelete;
    setQuestionToDelete(null);
    setBusy(true);
    setNotice(null);
    try {
      await deletePublishedQuestion(target.id);
      setNotice({ type: 'ok', text: 'Exercice supprimé.' });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const executeWipeModule = async () => {
    if (!moduleToWipe) return;
    const mod = moduleToWipe;
    setModuleToWipe(null);
    setBusy(true);
    try {
      const label = mod.shortTitle || mod.title;
      const res = await softDeleteModuleQuestionsWithTrash(mod.id, label, actor);
      setSecurityRefreshKey((k) => k + 1);
      setNotice({ type: 'ok', text: `${res.deleted} exercice(s) retiré(s) de ${label}.` });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const executeWipeAll = async () => {
    setWipeAllStep(0);
    setBusy(true);
    try {
      const res = await deleteAllQuestions();
      setSecurityRefreshKey((k) => k + 1);
      setNotice({ type: 'ok', text: `${res.deleted} exercice(s) supprimé(s).` });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveUpdateBanner = async (enabled: boolean) => {
    if (!updateCfg) return;
    if (!isValidHttpsUrl(updateCfg.url)) {
      setNotice({ type: 'err', text: 'Le lien doit commencer par https://.' });
      return;
    }
    setBusy(true);
    try {
      const next = { ...updateCfg, enabled };
      await saveAppUpdateConfig(next);
      setUpdateCfg(next);
      setNotice({ type: 'ok', text: enabled ? 'Annonce publiée.' : 'Annonce masquée.' });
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
              ? 'border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]'
              : 'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]'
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

      {/* LEVEL 3: Lesson Question Inspector */}
      {selectedModule && (inspectingLesson || inspectOrphans) ? (
        <section className="liquid-sheet rounded-[26px] p-5 sm:p-6">
          <button
            type="button"
            onClick={() => {
              setInspectingLessonId(null);
              setInspectOrphans(false);
              setEditingQuestionId(null);
              setQuestionSearch('');
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Retour aux cours ({selectedModule.shortTitle || selectedModule.title})</span>
          </button>

          <div className="mt-4">
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              {inspectOrphans
                ? 'Exercices sans cours associé'
                : inspectingLesson?.title || 'Exercices du cours'}
            </h2>
            <p className="text-xs text-[var(--subtle)]">
              {inspectedQuestions.length} exercice(s) — vérifiez, modifiez ou déplacez si besoin.
            </p>
          </div>

          {/* Search & Type Filter */}
          <div className="mt-3.5 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]" />
              <input
                type="text"
                value={questionSearch}
                onChange={(e) => setQuestionSearch(e.target.value)}
                placeholder="Rechercher un exercice…"
                className="min-h-[42px] w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] pl-9 pr-3 text-xs text-[var(--ink)] outline-none focus:border-[var(--primary)]"
              />
            </div>
            <div className="flex gap-1.5">
              {(['all', 'QCU', 'QCM'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setQuestionTypeFilter(t)}
                  className={`min-h-[42px] rounded-xl px-3 text-xs font-bold transition ${
                    questionTypeFilter === t
                      ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                      : 'border border-[var(--outline-soft)] bg-[var(--surface)] text-[var(--muted)]'
                  }`}
                >
                  {t === 'all' ? 'Tous' : t}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {inspectedQuestions.length === 0 ? (
              <div className="liquid-group rounded-2xl px-4 py-8 text-center text-xs text-[var(--subtle)]">
                Aucun exercice rattaché ici.
              </div>
            ) : (
              inspectedQuestions.map((q, idx) => {
                const isEditing = editingQuestionId === q.id;
                return (
                  <article key={q.id} className="liquid-group rounded-2xl p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-num text-[11px] font-bold text-[var(--subtle)]">
                          #{idx + 1}
                        </span>
                        <span className="rounded-lg bg-[var(--primary-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--primary)]">
                          {q.questionType}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => (isEditing ? setEditingQuestionId(null) : openQuestionEditor(q))}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--outline)] px-2.5 text-[11px] font-semibold text-[var(--ink)]"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>{isEditing ? 'Fermer' : 'Modifier'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setQuestionToDelete(q)}
                          aria-label="Supprimer l’exercice"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {!isEditing ? (
                      <>
                        <p className="mt-2.5 text-sm font-semibold leading-snug text-[var(--ink)]">
                          {q.prompt}
                        </p>

                        <div className="mt-2.5 space-y-1.5">
                          {q.options.map((opt, oIdx) => {
                            const isRight = q.correctIndices.includes(oIdx);
                            return (
                              <div
                                key={oIdx}
                                className={`flex items-start gap-2 rounded-xl px-3 py-1.5 ${
                                  isRight
                                    ? 'border border-[var(--success)]/35 bg-[var(--success-soft)] font-semibold text-[var(--success)]'
                                    : 'bg-[var(--bg)]/60 text-[var(--muted)]'
                                }`}
                              >
                                <span className="font-mono-num font-bold">
                                  {indexToLetter(oIdx)}.
                                </span>
                                <span className="flex-1">{opt}</span>
                                {isRight && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                              </div>
                            );
                          })}
                        </div>

                        {q.explanation && (
                          <p className="mt-2 rounded-xl bg-[var(--bg)]/60 px-3 py-2 text-[11px] leading-relaxed text-[var(--subtle)]">
                            {q.explanation}
                          </p>
                        )}

                        {/* Quick Reassign to another lesson */}
                        <div className="mt-3 flex items-center gap-2 border-t border-[var(--outline-soft)] pt-2.5">
                          <span className="shrink-0 text-[11px] font-semibold text-[var(--subtle)]">
                            Cours :
                          </span>
                          <select
                            aria-label="Changer le cours associé"
                            disabled={busy}
                            value={q.lessonId || ''}
                            onChange={(e) => void handleQuickReassignQuestion(q, e.target.value)}
                            className="min-h-[36px] flex-1 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)]"
                          >
                            <option value="">— Non rattaché —</option>
                            {lessons.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.title} ({l.moduleTitle || l.moduleId})
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    ) : (
                      <div className="mt-3 space-y-2.5">
                        <textarea
                          rows={2}
                          value={editPrompt}
                          onChange={(e) => setEditPrompt(e.target.value)}
                          className="w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] p-2.5 text-xs font-medium text-[var(--ink)]"
                        />
                        <div className="space-y-1.5">
                          {editOptions.map((opt, oIdx) => {
                            const isRight = editCorrectIndices.includes(oIdx);
                            return (
                              <div key={oIdx} className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (q.questionType === 'QCU') {
                                      setEditCorrectIndices([oIdx]);
                                    } else {
                                      setEditCorrectIndices((prev) =>
                                        prev.includes(oIdx)
                                          ? prev.length > 1
                                            ? prev.filter((x) => x !== oIdx)
                                            : prev
                                          : [...prev, oIdx].sort((a, b) => a - b)
                                      );
                                    }
                                  }}
                                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                                    isRight
                                      ? 'bg-[var(--success)] text-white'
                                      : 'border border-[var(--outline)] bg-[var(--bg)] text-[var(--muted)]'
                                  }`}
                                >
                                  {indexToLetter(oIdx)}
                                </button>
                                <input
                                  type="text"
                                  value={opt}
                                  onChange={(e) => {
                                    const next = [...editOptions];
                                    next[oIdx] = e.target.value;
                                    setEditOptions(next);
                                  }}
                                  className="min-w-0 flex-1 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-2.5 py-2 text-xs text-[var(--ink)]"
                                />
                              </div>
                            );
                          })}
                        </div>
                        <select
                          value={editTargetLessonId}
                          onChange={(e) => setEditTargetLessonId(e.target.value)}
                          aria-label="Cours associé"
                          className="min-h-[38px] w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                        >
                          <option value="">— Non rattaché —</option>
                          {lessons.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.title} ({l.moduleTitle || l.moduleId})
                            </option>
                          ))}
                        </select>
                        <textarea
                          rows={2}
                          value={editExplanation}
                          onChange={(e) => setEditExplanation(e.target.value)}
                          placeholder="Explication…"
                          className="w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] p-2.5 text-xs text-[var(--ink)]"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingQuestionId(null)}
                            className="min-h-[38px] rounded-xl border border-[var(--outline)] px-3 text-xs font-semibold text-[var(--muted)]"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void saveQuestionEdit(q)}
                            className="min-h-[38px] rounded-xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]"
                          >
                            Enregistrer
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </section>
      ) : selectedModule ? (
        /* LEVEL 2: Module's Lessons List */
        <section className="liquid-sheet rounded-[26px] p-5 sm:p-6">
          <button
            type="button"
            onClick={() => setSelectedModuleId(null)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Tous les modules</span>
          </button>

          <div className="mt-4 flex items-center gap-3">
            <ModuleArtwork
              artworkKey={selectedModule.artworkKey}
              code={selectedModule.code}
              title={selectedModule.title}
              size="sm"
            />
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold text-[var(--ink)]">
                {selectedModule.title}
              </h2>
              <p className="text-xs text-[var(--subtle)]">
                {moduleLessons.length} cours · {questions.filter((q) => q.moduleId === selectedModule.id).length} exercice(s)
              </p>
            </div>
          </div>

          {moduleOrphanQuestions.length > 0 && (
            <button
              type="button"
              onClick={() => setInspectOrphans(true)}
              className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] px-4 py-3 text-left text-xs font-bold text-[var(--warning)]"
            >
              <span>
                {moduleOrphanQuestions.length} exercice(s) de ce module ne sont attachés à aucun cours
              </span>
              <span className="shrink-0 underline">Classer →</span>
            </button>
          )}

          <div className="mt-4 space-y-2">
            {moduleLessons.length === 0 ? (
              <div className="liquid-group rounded-2xl px-4 py-8 text-center text-xs text-[var(--subtle)]">
                Aucun cours dans ce module pour l’instant.
              </div>
            ) : (
              moduleLessons.map((lesson, idx) => {
                const qCount = questionCountByLesson.get(lesson.id) || 0;
                const dragProps = lessonsReorder.getItemProps(lesson.id, idx);
                return (
                  <div
                    key={lesson.id}
                    ref={dragProps.ref}
                    onPointerDown={dragProps.onPointerDown}
                    onContextMenu={dragProps.onContextMenu}
                    style={dragProps.style}
                    className={
                      dragProps.isDraggedItem
                        ? 'flex min-h-[96px] items-center justify-center rounded-2xl border-2 border-dashed border-[var(--primary)]/55 bg-[var(--primary-soft)]/35'
                        : 'liquid-group rounded-2xl p-3.5 text-xs select-none'
                    }
                  >
                    {!dragProps.isDraggedItem && (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-start gap-2.5">
                            <span
                              data-drag-handle="true"
                              aria-label="Glisser pour réordonner"
                              className="flex h-8 w-6 shrink-0 cursor-grab items-center justify-center rounded-lg text-[var(--subtle)] hover:text-[var(--primary)] active:cursor-grabbing touch-none"
                            >
                              <GripVertical className="h-4 w-4" />
                            </span>
                            <span
                              className={`mt-0.5 w-6 shrink-0 font-condensed text-[20px] font-extrabold leading-none tabular-nums ${
                                lessonsReorder.isDragging
                                  ? 'text-[var(--primary)]'
                                  : 'text-[var(--primary)]/70'
                              }`}
                            >
                              {String(dragProps.visualIndex + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold leading-snug text-[var(--ink)]">
                                {lesson.title}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--subtle)]">
                                <span>
                                  {lesson.contentType === 'pdf'
                                    ? lesson.driveUrl
                                      ? 'PDF Drive'
                                      : 'PDF'
                                    : 'Résumé'}
                                  {lesson.pageCount ? ` · ${lesson.pageCount} p.` : ''}
                                </span>
                                <span
                                  className={`rounded-md px-2 py-0.5 font-mono-num font-bold tabular-nums ${
                                    qCount === 0
                                      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                                      : qCount < 10
                                      ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                                      : 'bg-[var(--success-soft)] text-[var(--success)]'
                                  }`}
                                >
                                  {qCount} exercice{qCount > 1 ? 's' : ''}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div data-no-drag="true" className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setLessonToRename(lesson)}
                              aria-label={`Renommer ${lesson.title}`}
                              className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary)]"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setLessonToDelete(lesson)}
                              aria-label={`Supprimer ${lesson.title}`}
                              className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--danger-soft)] text-[var(--danger)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div
                          data-no-drag="true"
                          className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--outline-soft)] pt-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setInspectOrphans(false);
                              setInspectingLessonId(lesson.id);
                            }}
                            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--primary-soft)] px-3 text-xs font-bold text-[var(--primary)] transition-transform active:scale-[0.98]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Voir les exercices ({qCount})</span>
                          </button>

                          <select
                            aria-label={`Déplacer ${lesson.title}`}
                            disabled={busy}
                            value={lesson.moduleId}
                            onChange={(e) => void handleMoveLesson(lesson, e.target.value)}
                            className="min-h-[38px] max-w-[165px] rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--ink)]"
                          >
                            {orderedModules.map((m) => (
                              <option key={m.id} value={m.id}>
                                ↳ {m.shortTitle || m.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      ) : (
        /* LEVEL 1: Visual Modules Grid (Drag & Drop Reorderable with Live Numbers) */
        <section className="liquid-sheet rounded-[26px] p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)]">
              <FolderOpen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[var(--ink)] sm:text-lg">
                Modules et cours
              </h2>
              <p className="text-xs text-[var(--subtle)]">
                Maintenez ou glissez la poignée pour réordonner · touchez pour ouvrir.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {moduleStats.map(({ module, lessonsCount, questionsCount, orphanCount }, idx) => {
              const dragProps = modulesReorder.getItemProps(module.id, idx);
              return (
                <div
                  key={module.id}
                  ref={dragProps.ref}
                  onPointerDown={dragProps.onPointerDown}
                  onContextMenu={dragProps.onContextMenu}
                  style={dragProps.style}
                  className={
                    dragProps.isDraggedItem
                      ? 'flex min-h-[70px] w-full items-center justify-center rounded-2xl border-2 border-dashed border-[var(--primary)]/55 bg-[var(--primary-soft)]/35'
                      : 'liquid-group flex w-full items-center gap-2 rounded-2xl p-3 select-none transition-transform duration-150 hover:border-[var(--primary)]/45'
                  }
                >
                  {!dragProps.isDraggedItem && (
                    <>
                      <span
                        data-drag-handle="true"
                        aria-label="Glisser pour réordonner"
                        className="flex h-9 w-6 shrink-0 cursor-grab items-center justify-center rounded-lg text-[var(--subtle)] hover:text-[var(--primary)] active:cursor-grabbing touch-none"
                      >
                        <GripVertical className="h-4 w-4" />
                      </span>
                      <span
                        className={`w-6 shrink-0 font-condensed text-[21px] font-extrabold leading-none tabular-nums ${
                          modulesReorder.isDragging
                            ? 'text-[var(--primary)]'
                            : 'text-[var(--primary)]/70'
                        }`}
                      >
                        {String(dragProps.visualIndex + 1).padStart(2, '0')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (modulesReorder.shouldSuppressClick()) return;
                          setSelectedModuleId(module.id);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <ModuleArtwork
                          artworkKey={module.artworkKey}
                          code={module.code}
                          title={module.title}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-[var(--ink)]">
                            {module.shortTitle || module.title}
                          </p>
                          <p className="mt-0.5 font-mono-num text-[11px] text-[var(--subtle)] tabular-nums">
                            {lessonsCount} cours · {questionsCount} Q
                            {orphanCount > 0 ? ` · ${orphanCount} à classer` : ''}
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--subtle)]" />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Floating Sticky Module Card During Admin Drag */}
      {modulesReorder.isDragging &&
        modulesReorder.draggingItem &&
        modulesReorder.floatingOverlayStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={modulesReorder.registerFloatingRef}
            style={modulesReorder.floatingOverlayStyle}
            className="liquid-glass-modal flex items-center gap-2.5 rounded-2xl p-3"
          >
            <span className="w-6 shrink-0 font-condensed text-[22px] font-extrabold leading-none text-[var(--primary)] tabular-nums">
              {String(modulesReorder.draggingVisualNumber).padStart(2, '0')}
            </span>
            <ModuleArtwork
              artworkKey={modulesReorder.draggingItem.module.artworkKey}
              code={modulesReorder.draggingItem.module.code}
              title={modulesReorder.draggingItem.module.title}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-[var(--ink)]">
                {modulesReorder.draggingItem.module.shortTitle ||
                  modulesReorder.draggingItem.module.title}
              </p>
              <p className="font-mono-num text-[11px] text-[var(--subtle)] tabular-nums">
                {modulesReorder.draggingItem.lessonsCount} cours ·{' '}
                {modulesReorder.draggingItem.questionsCount} Q
              </p>
            </div>
          </div>,
          document.body
        )}

      {/* Floating Sticky Lesson Card During Admin Drag */}
      {lessonsReorder.isDragging &&
        lessonsReorder.draggingItem &&
        lessonsReorder.floatingOverlayStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={lessonsReorder.registerFloatingRef}
            style={lessonsReorder.floatingOverlayStyle}
            className="liquid-glass-modal flex items-center gap-2.5 rounded-2xl p-3.5"
          >
            <span className="w-6 shrink-0 font-condensed text-[22px] font-extrabold leading-none text-[var(--primary)] tabular-nums">
              {String(lessonsReorder.draggingVisualNumber).padStart(2, '0')}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-[var(--ink)]">
                {lessonsReorder.draggingItem.title}
              </p>
              <p className="text-[11px] text-[var(--subtle)]">
                {questionCountByLesson.get(lessonsReorder.draggingItem.id) || 0} exercice(s)
              </p>
            </div>
          </div>,
          document.body
        )}

      {/* Collapsed Advanced Tools Disclosure */}
      <section className="liquid-sheet rounded-[24px]">
        <button
          type="button"
          onClick={() => void handleToggleAdvanced()}
          className="flex min-h-[56px] w-full items-center justify-between gap-3 px-5 py-3 text-left"
        >
          <div className="flex items-center gap-3">
            <Wrench className="h-4.5 w-4.5 text-[var(--muted)]" />
            <div>
              <p className="text-sm font-bold text-[var(--ink)]">Outils avancés</p>
              <p className="text-[11px] text-[var(--subtle)]">
                Signalements, annonce étudiant, sauvegarde et nettoyage
              </p>
            </div>
          </div>
          {showAdvanced ? (
            <ChevronUp className="h-4 w-4 text-[var(--muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--muted)]" />
          )}
        </button>

        {showAdvanced && (
          <div className="space-y-4 border-t border-[var(--outline-soft)] p-4 sm:p-5">
            {/* Student Question Reports */}
            <div className="liquid-group rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <Flag className="h-4 w-4 text-[var(--primary)]" />
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  Signalements d’étudiants ({reports ? reports.filter((r) => r.status === 'open').length : 0})
                </h3>
              </div>
              {!reports ? (
                <p className="mt-2 text-xs text-[var(--subtle)]">Chargement…</p>
              ) : reports.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--subtle)]">Aucun signalement reçu.</p>
              ) : (
                <div className="mt-2.5 max-h-56 divide-y divide-[var(--outline-soft)] overflow-y-auto pr-1">
                  {reports.map((r) => (
                    <div key={r.id} className="flex items-start justify-between gap-2 py-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <span className="font-bold text-[var(--ink)]">
                          {REPORT_REASON_LABELS[r.reason]}
                        </span>
                        <p className="line-clamp-2 text-[var(--muted)]">{r.questionPrompt}</p>
                        {r.note && <p className="italic text-[var(--subtle)]">« {r.note} »</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {r.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => {
                              void updateQuestionReportStatus(r.id, 'resolved', actor).then(() =>
                                setReports((prev) =>
                                  prev ? prev.map((x) => (x.id === r.id ? { ...x, status: 'resolved' } : x)) : prev
                                )
                              );
                            }}
                            className="rounded-lg bg-[var(--success-soft)] px-2 py-1 text-[11px] font-bold text-[var(--success)]"
                          >
                            Résolu
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            void deleteQuestionReport(r.id, actor).then(() =>
                              setReports((prev) => (prev ? prev.filter((x) => x.id !== r.id) : prev))
                            );
                          }}
                          aria-label="Supprimer le signalement"
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Update Notice Banner */}
            {updateCfg && (
              <div className="liquid-group space-y-2.5 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bell className="h-4 w-4 text-[var(--primary)]" />
                    <h3 className="text-sm font-bold text-[var(--ink)]">Message de mise à jour</h3>
                  </div>
                  <span className="text-[11px] font-bold text-[var(--subtle)]">
                    {updateCfg.enabled ? 'Visible' : 'Masqué'}
                  </span>
                </div>
                <input
                  type="text"
                  value={updateCfg.message}
                  onChange={(e) => setUpdateCfg((c) => (c ? { ...c, message: e.target.value } : c))}
                  placeholder="Message court pour les étudiants…"
                  className="min-h-[40px] w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)]"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveUpdateBanner(true)}
                    className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)]"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    <span>Publier</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveUpdateBanner(false)}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[var(--outline)] px-3 text-xs font-bold text-[var(--ink)]"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>Masquer</span>
                  </button>
                </div>
              </div>
            )}

            {/* Danger Zone: Wipe module or all */}
            <div className="liquid-group space-y-2 rounded-2xl p-4">
              <p className="text-xs font-bold text-[var(--danger)]">Nettoyage des exercices</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                {selectedModule && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setModuleToWipe(selectedModule)}
                    className="min-h-[40px] flex-1 rounded-xl bg-[var(--danger-soft)] px-3 text-xs font-bold text-[var(--danger)]"
                  >
                    Vider {selectedModule.shortTitle || selectedModule.title}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy || questions.length === 0}
                  onClick={() => setWipeAllStep(1)}
                  className="min-h-[40px] flex-1 rounded-xl border border-[var(--danger)]/40 px-3 text-xs font-bold text-[var(--danger)]"
                >
                  Tout supprimer ({questions.length})
                </button>
              </div>
            </div>

            {/* Backups & Trash */}
            <AdminSecurityPanel
              key={securityRefreshKey}
              actor={actor}
              onRefreshData={onRefreshData}
            />
          </div>
        )}
      </section>

      {/* Dialogs */}
      <RenameDialog
        open={Boolean(lessonToRename)}
        title="Renommer le cours"
        label="Nouveau nom (visible chez tous les étudiants)"
        initialValue={lessonToRename?.title || ''}
        busy={busy}
        onCancel={() => setLessonToRename(null)}
        onSave={(nextTitle) => void handleRenameLesson(nextTitle)}
      />

      <ConfirmDialog
        open={Boolean(lessonToDelete)}
        title="Supprimer ce cours ?"
        description={
          lessonToDelete ? (
            <p>
              Le cours{' '}
              <strong className="font-semibold text-[var(--ink)]">
                « {lessonToDelete.title} »
              </strong>{' '}
              sera retiré pour tous les étudiants.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Supprimer"
        intent="destructive"
        onCancel={() => setLessonToDelete(null)}
        onConfirm={() => void executeDeleteLesson()}
      />

      <ConfirmDialog
        open={Boolean(questionToDelete)}
        title="Supprimer cet exercice ?"
        description={
          questionToDelete ? (
            <p className="line-clamp-3">« {questionToDelete.prompt} »</p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Supprimer"
        intent="destructive"
        onCancel={() => setQuestionToDelete(null)}
        onConfirm={() => void executeDeleteQuestion()}
      />

      <ConfirmDialog
        open={Boolean(moduleToWipe)}
        title={`Vider les exercices de ${moduleToWipe?.shortTitle || moduleToWipe?.title || ''} ?`}
        description={<p>Tous les exercices de ce module seront supprimés.</p>}
        safeLabel="Annuler"
        confirmLabel="Vider"
        intent="destructive"
        onCancel={() => setModuleToWipe(null)}
        onConfirm={() => void executeWipeModule()}
      />

      <ConfirmDialog
        open={wipeAllStep === 1}
        title="Supprimer tous les exercices ?"
        description={<p>Les {questions.length} exercices seront supprimés.</p>}
        safeLabel="Annuler"
        confirmLabel="Continuer"
        intent="destructive"
        onCancel={() => setWipeAllStep(0)}
        onConfirm={() => setWipeAllStep(2)}
      />

      <ConfirmDialog
        open={wipeAllStep === 2}
        title="Confirmer la suppression totale ?"
        description={<p>Action définitive pour tous les étudiants.</p>}
        safeLabel="Annuler"
        confirmLabel="Tout supprimer"
        intent="destructive"
        onCancel={() => setWipeAllStep(0)}
        onConfirm={() => void executeWipeAll()}
      />
    </div>
  );
};
