import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CheckCircle2,
  Edit3,
  EyeOff,
  Trash2,
  Users,
} from 'lucide-react';
import type { CourseModule, Lesson, Question, UserProfile } from '../../types';
import {
  deleteAllQuestions,
  deleteUserProfile,
  fetchAllUsersForAdmin,
  fetchAppUpdateConfig,
  isValidHttpsUrl,
  renameLessonTitle,
  saveAppUpdateConfig,
  updateLessonModule,
  type AppUpdateConfig,
} from '../../lib/adminOps';
import {
  logAdminAction,
  softDeleteLessonWithTrash,
  softDeleteModuleQuestionsWithTrash,
} from '../../lib/securityOps';
import { formatFriendlyFirestoreError } from '../../lib/firebase';
import { ConfirmDialog } from '../ConfirmDialog';
import { RenameDialog } from '../AdminQuickModals';
import { AdminSecurityPanel } from './AdminSecurityPanel';
import { AdminHealthPanel } from './AdminHealthPanel';
import { AdminQualityPanel } from './AdminQualityPanel';

interface AdminManageTabProps {
  adminUid: string;
  adminEmail: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  questionsVersion?: number;
  studentCount?: number | null;
  isOnline: boolean;
  onRefreshData: () => Promise<void>;
}

export const AdminManageTab: React.FC<AdminManageTabProps> = ({
  adminUid,
  adminEmail,
  modules,
  lessons,
  questions,
  questionsVersion,
  studentCount = null,
  isOnline,
  onRefreshData,
}) => {
  const actor = useMemo(
    () => ({ uid: adminUid, email: adminEmail }),
    [adminUid, adminEmail]
  );
  const [securityRefreshKey, setSecurityRefreshKey] = useState(0);
  const [selectedModuleId, setSelectedModuleId] = useState('all');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Confirm dialogs
  const [moduleToWipe, setModuleToWipe] = useState<CourseModule | null>(null);
  const [wipeAllStep, setWipeAllStep] = useState<0 | 1 | 2>(0);
  const [lessonToRename, setLessonToRename] = useState<Lesson | null>(null);
  const [lessonToDelete, setLessonToDelete] = useState<Lesson | null>(null);
  const [userToDelete, setUserToDelete] = useState<UserProfile | null>(null);

  // Users state
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);

  // App Update Notice (`app_config/update`)
  const [updateCfg, setUpdateCfg] = useState<AppUpdateConfig>({
    versionCode: 1,
    versionName: '',
    message: '',
    url: '',
    enabled: false,
  });
  const [updateBusy, setUpdateBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setUsersLoading(true);
    void Promise.all([fetchAllUsersForAdmin(), fetchAppUpdateConfig()])
      .then(([loadedUsers, cfg]) => {
        if (!active) return;
        setUsersList(loadedUsers);
        setUpdateCfg(cfg);
      })
      .finally(() => {
        if (active) setUsersLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredLessons = useMemo(
    () =>
      selectedModuleId === 'all'
        ? lessons
        : lessons.filter((l) => l.moduleId === selectedModuleId),
    [lessons, selectedModuleId]
  );

  const selectedModuleObj = useMemo(
    () => modules.find((m) => m.id === selectedModuleId) || null,
    [modules, selectedModuleId]
  );

  const coverageList = useMemo(() => {
    const qCounts = new Map<string, number>();
    for (const q of questions) {
      if (q.lessonId) qCounts.set(q.lessonId, (qCounts.get(q.lessonId) || 0) + 1);
    }
    return filteredLessons
      .map((lesson) => ({
        lesson,
        count: qCounts.get(lesson.id) || 0,
      }))
      .sort((a, b) => a.count - b.count || a.lesson.title.localeCompare(b.lesson.title, 'fr'));
  }, [filteredLessons, questions]);

  const moduleQCount = (modId: string) =>
    questions.filter((q) => q.moduleId === modId).length;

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
      setSecurityRefreshKey((k) => k + 1);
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

  const executeWipeModule = async () => {
    if (!moduleToWipe) return;
    const mod = moduleToWipe;
    setModuleToWipe(null);
    setBusy(true);
    setNotice(null);
    try {
      const modLabel = mod.shortTitle || mod.title;
      const res = await softDeleteModuleQuestionsWithTrash(mod.id, modLabel, actor);
      setSecurityRefreshKey((k) => k + 1);
      setNotice({
        type: 'ok',
        text: `${res.deleted} question(s) supprimée(s) de ${modLabel}${
          res.savedToTrash ? ' (récupérable dans la corbeille).' : ' (snapshot trop volumineux).'
        }`,
      });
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
    setNotice(null);
    try {
      const res = await deleteAllQuestions();
      void logAdminAction(actor, {
        action: 'wipe_all_questions',
        entityType: 'questions_batch',
        summary: `Réinitialisation totale : ${res.deleted} question(s) supprimée(s).`,
      });
      setSecurityRefreshKey((k) => k + 1);
      setNotice({
        type: 'ok',
        text: `${res.deleted} question(s) supprimée(s). Banque réinitialisée.`,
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
      void logAdminAction(actor, {
        action: 'rename_lesson',
        entityType: 'lesson',
        entityId: target.id,
        summary: `Cours renommé : « ${target.title} » -> « ${nextTitle} ».`,
      });
      setSecurityRefreshKey((k) => k + 1);
      setLessonToRename(null);
      setNotice({
        type: 'ok',
        text: `Cours renommé en « ${nextTitle} » pour tous les étudiants.`,
      });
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
      const res = await softDeleteLessonWithTrash(target.id, target.title, actor);
      setSecurityRefreshKey((k) => k + 1);
      setNotice({
        type: 'ok',
        text: res.savedToTrash
          ? `Cours « ${target.title} » déplacé dans la corbeille (métadonnées récupérables).`
          : `Cours « ${target.title} » supprimé.`,
      });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const executeDeleteUser = async () => {
    if (!userToDelete) return;
    const target = userToDelete;
    setUserToDelete(null);
    setBusy(true);
    setNotice(null);
    try {
      await deleteUserProfile(target.userId);
      void logAdminAction(actor, {
        action: 'delete_user',
        entityType: 'user',
        entityId: target.userId,
        summary: `Compte étudiant « ${target.displayName} » (${target.email || '—'}) supprimé par Admin.`,
      });
      setSecurityRefreshKey((k) => k + 1);
      setUsersList((prev) => prev.filter((u) => u.userId !== target.userId));
      setNotice({ type: 'ok', text: `Compte « ${target.displayName} » supprimé.` });
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveUpdateNotice = async (enabled: boolean) => {
    setNotice(null);
    if (!isValidHttpsUrl(updateCfg.url)) {
      setNotice({ type: 'err', text: 'Le lien de mise à jour doit commencer par https:// (ou être vide).' });
      return;
    }
    setUpdateBusy(true);
    try {
      const next = { ...updateCfg, enabled };
      await saveAppUpdateConfig(next);
      void logAdminAction(actor, {
        action: enabled ? 'publish_update_notice' : 'hide_update_notice',
        entityType: 'app_config',
        entityId: 'update',
        summary: enabled
          ? `Annonce de mise à jour publiée (v${next.versionName || next.versionCode}).`
          : 'Annonce de mise à jour masquée.',
      });
      setSecurityRefreshKey((k) => k + 1);
      setUpdateCfg(next);
      setNotice({
        type: 'ok',
        text: enabled ? 'Annonce de mise à jour publiée.' : 'Annonce de mise à jour masquée.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setUpdateBusy(false);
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

      {/* Module Filter Chips */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedModuleId('all')}
          className={`min-h-[38px] shrink-0 rounded-full px-3.5 text-xs font-bold transition whitespace-nowrap ${
            selectedModuleId === 'all'
              ? 'bg-[var(--primary)] text-[var(--on-primary)]'
              : 'border border-[var(--outline-soft)] bg-[var(--surface)] text-[var(--muted)]'
          }`}
        >
          Tous ({lessons.length})
        </button>
        {modules.map((m) => {
          const count = lessons.filter((l) => l.moduleId === m.id).length;
          const active = selectedModuleId === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedModuleId(m.id)}
              className={`min-h-[38px] shrink-0 rounded-full px-3.5 text-xs font-bold transition whitespace-nowrap ${
                active
                  ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                  : 'border border-[var(--outline-soft)] bg-[var(--surface)] text-[var(--muted)]'
              }`}
            >
              {m.shortTitle || m.title} ({count})
            </button>
          );
        })}
      </div>

      {/* Question Bank Coverage & Cleanup */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--ink)]">
              Couverture QCM & nettoyage
            </h2>
            <p className="text-xs text-[var(--subtle)]">
              Trié du moins couvert au plus couvert ({questions.length} Q au total).
            </p>
          </div>
        </div>

        <div className="mt-3 max-h-64 divide-y divide-[var(--outline-soft)] overflow-y-auto pr-1">
          {coverageList.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">Aucune leçon ici.</p>
          ) : (
            coverageList.map(({ lesson, count }) => (
              <div key={lesson.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[var(--ink)]">{lesson.title}</p>
                  <p className="truncate text-[11px] text-[var(--subtle)]">
                    {lesson.moduleTitle || lesson.moduleId}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-lg px-2 py-0.5 font-mono-num text-[11px] font-bold tabular-nums ${
                    count === 0
                      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                      : count < 10
                      ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                      : 'bg-[var(--success-soft)] text-[var(--success)]'
                  }`}
                >
                  {count} Q
                </span>
              </div>
            ))
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {selectedModuleObj && (
            <button
              type="button"
              disabled={busy || moduleQCount(selectedModuleObj.id) === 0}
              onClick={() => setModuleToWipe(selectedModuleObj)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--danger-soft)] px-3 text-xs font-bold text-[var(--danger)] disabled:opacity-45"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Vider les QCM de {selectedModuleObj.shortTitle || selectedModuleObj.title}</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy || questions.length === 0}
            onClick={() => setWipeAllStep(1)}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--danger)]/45 px-3 text-xs font-bold text-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Supprimer tous les QCM et QCU</span>
          </button>
        </div>
      </section>

      {/* Lessons Management */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-[var(--primary)]" />
          <h3 className="font-display text-base font-bold text-[var(--ink)]">
            Gestion des cours ({filteredLessons.length})
          </h3>
        </div>

        <div className="mt-3 max-h-72 divide-y divide-[var(--outline-soft)] overflow-y-auto pr-1">
          {filteredLessons.map((lesson) => (
            <div key={lesson.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs sm:text-sm font-semibold text-[var(--ink)]">
                  {lesson.title}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label={`Réaffecter ${lesson.title}`}
                  value={lesson.moduleId}
                  disabled={busy}
                  onChange={(e) => void handleMoveLesson(lesson, e.target.value)}
                  className="max-w-[140px] rounded-lg border border-[var(--outline)] bg-[var(--bg)] px-2 py-1 text-[11px] font-medium"
                >
                  {modules.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.shortTitle || m.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setLessonToRename(lesson)}
                  disabled={busy}
                  aria-label={`Renommer ${lesson.title}`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary)]"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLessonToDelete(lesson)}
                  aria-label={`Supprimer ${lesson.title}`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Student Accounts Management */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[var(--primary)]" />
          <h3 className="font-display text-base font-bold text-[var(--ink)]">
            Comptes étudiants ({usersList.length})
          </h3>
        </div>

        <div className="mt-3 max-h-72 divide-y divide-[var(--outline-soft)] overflow-y-auto pr-1">
          {usersLoading ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">Chargement des comptes…</p>
          ) : usersList.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--subtle)]">Aucun compte trouvé.</p>
          ) : (
            usersList.map((u) => (
              <div key={u.userId} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#063226] text-xs font-bold text-[#F2D79A]">
                    {u.initials}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs sm:text-sm font-semibold text-[var(--ink)]">
                      {u.displayName}
                    </p>
                    <p className="truncate text-[11px] text-[var(--subtle)]">
                      {u.email} · {u.track} · {u.completedLessonIds.length} cours lus
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setUserToDelete(u)}
                  aria-label={`Supprimer ${u.displayName}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* App Update Notice Manager (`app_config/update`) */}
      <section className="mc-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-[var(--primary)]" />
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Annonce de mise à jour (app_config/update)
            </h3>
          </div>
          <span
            className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
              updateCfg.enabled
                ? 'bg-[var(--success-soft)] text-[var(--success)]'
                : 'bg-[var(--surface-variant)] text-[var(--subtle)]'
            }`}
          >
            {updateCfg.enabled ? 'Visible' : 'Masquée'}
          </span>
        </div>

        <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            type="number"
            min={1}
            value={updateCfg.versionCode}
            onChange={(e) => setUpdateCfg((c) => ({ ...c, versionCode: Number(e.target.value) || 1 }))}
            placeholder="Code version (ex: 5)"
            className="min-h-[44px] rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm font-mono-num text-[var(--ink)] outline-none focus:border-[var(--primary)]"
          />
          <input
            type="text"
            value={updateCfg.versionName}
            onChange={(e) => setUpdateCfg((c) => ({ ...c, versionName: e.target.value }))}
            placeholder="Nom (ex: 5.0)"
            className="min-h-[44px] rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
          />
        </div>
        <input
          type="text"
          value={updateCfg.message}
          onChange={(e) => setUpdateCfg((c) => ({ ...c, message: e.target.value }))}
          placeholder="Message court pour les étudiants"
          className="mt-3 min-h-[44px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
        />
        <input
          type="url"
          value={updateCfg.url}
          onChange={(e) => setUpdateCfg((c) => ({ ...c, url: e.target.value }))}
          placeholder="Lien https://..."
          className="mt-3 min-h-[44px] w-full rounded-2xl border border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--primary)]"
        />

        <div className="mt-3.5 flex gap-2">
          <button
            type="button"
            disabled={updateBusy}
            onClick={() => void handleSaveUpdateNotice(true)}
            className="flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] disabled:opacity-55"
          >
            <Bell className="h-4 w-4" />
            <span>Publier l’annonce</span>
          </button>
          <button
            type="button"
            disabled={updateBusy}
            onClick={() => void handleSaveUpdateNotice(false)}
            className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-4 text-xs font-bold text-[var(--ink)] disabled:opacity-55"
          >
            <EyeOff className="h-4 w-4" />
            <span>Masquer</span>
          </button>
        </div>
      </section>

      {/* Admin-Only Content Quality Audit, Drafts & Student Reports */}
      <AdminQualityPanel
        actor={actor}
        modules={modules}
        lessons={lessons}
        questions={questions}
        onRefreshData={onRefreshData}
      />

      {/* Admin-Only System Health Check */}
      <AdminHealthPanel
        modules={modules}
        lessons={lessons}
        questions={questions}
        questionsVersion={questionsVersion}
        studentCount={studentCount}
        isOnline={isOnline}
      />

      {/* Admin-Only Backups, Restore, Soft-Delete Trash & Audit Log */}
      <AdminSecurityPanel
        key={securityRefreshKey}
        actor={actor}
        onRefreshData={onRefreshData}
      />

      {/* Confirmation Dialogs for ALL Destructive Actions */}
      <ConfirmDialog
        open={Boolean(moduleToWipe)}
        title={`Vider les QCM de ${moduleToWipe?.shortTitle || moduleToWipe?.title || 'ce module'} ?`}
        description={
          moduleToWipe ? (
            <p>
              Les {moduleQCount(moduleToWipe.id)} questions du module{' '}
              <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
                « {moduleToWipe.shortTitle || moduleToWipe.title} »
              </strong>{' '}
              seront supprimées définitivement pour tous les étudiants.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Vider le module"
        intent="destructive"
        onCancel={() => setModuleToWipe(null)}
        onConfirm={() => void executeWipeModule()}
      />

      <ConfirmDialog
        open={wipeAllStep === 1}
        title="Supprimer tous les QCM et QCU ?"
        description={
          <p>
            Vous allez supprimer{' '}
            <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
              « {questions.length} questions »
            </strong>{' '}
            dans tous les modules. Cette action demande une seconde confirmation.
          </p>
        }
        safeLabel="Annuler"
        confirmLabel="Continuer"
        intent="destructive"
        onCancel={() => setWipeAllStep(0)}
        onConfirm={() => setWipeAllStep(2)}
      />

      <ConfirmDialog
        open={wipeAllStep === 2}
        title="Confirmer la suppression totale ?"
        description={
          <p>
            Dernière étape : l’intégralité de la banque{' '}
            <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
              « {questions.length} QCM/QCU »
            </strong>{' '}
            sera effacée de Firestore de façon irréversible.
          </p>
        }
        safeLabel="Annuler"
        confirmLabel="Tout supprimer"
        intent="destructive"
        onCancel={() => setWipeAllStep(0)}
        onConfirm={() => void executeWipeAll()}
      />

      <ConfirmDialog
        open={Boolean(lessonToDelete)}
        title="Supprimer ce cours ?"
        description={
          lessonToDelete ? (
            <p>
              Le cours{' '}
              <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
                « {lessonToDelete.title} »
              </strong>{' '}
              et ses fichiers PDF seront supprimés définitivement.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Supprimer le cours"
        intent="destructive"
        onCancel={() => setLessonToDelete(null)}
        onConfirm={() => void executeDeleteLesson()}
      />

      <ConfirmDialog
        open={Boolean(userToDelete)}
        title="Supprimer ce compte ?"
        description={
          userToDelete ? (
            <p>
              Le profil{' '}
              <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
                « {userToDelete.displayName} »
              </strong>{' '}
              sera supprimé de la base utilisateurs.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Supprimer le compte"
        intent="destructive"
        onCancel={() => setUserToDelete(null)}
        onConfirm={() => void executeDeleteUser()}
      />

      <RenameDialog
        open={Boolean(lessonToRename)}
        title="Renommer la leçon"
        label="Nouveau titre (visible chez tous les étudiants)"
        initialValue={lessonToRename?.title || ''}
        busy={busy}
        onCancel={() => setLessonToRename(null)}
        onSave={(nextTitle) => void handleRenameLesson(nextTitle)}
      />
    </div>
  );
};
