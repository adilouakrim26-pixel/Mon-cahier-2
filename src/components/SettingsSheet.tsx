import React, { useEffect, useState } from 'react';
import {
  ArrowUpDown,
  Bell,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Globe,
  HelpCircle,
  LogOut,
  Moon,
  Pencil,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import type { AttemptRecord, Lesson, Question, UserProfile } from '../types';
import {
  readStudyReminderPrefs,
  requestReminderPermission,
  saveStudyReminderPrefs,
  supportsBrowserNotifications,
  type StudyReminderPrefs,
} from '../lib/reminders';
import { AVATAR_PRESETS, type AvatarPresetId } from '../lib/avatars';
import type { BookmarkEntry } from '../lib/studentState';
import {
  deleteCachedPdfsForLessons,
  estimateDeviceStorage,
  formatBytesCompact,
  inspectCachedPdfsIntegrity,
  type PdfIntegrityReport,
  type StorageEstimateInfo,
} from '../lib/localCache';
import { APP_VERSION_NAME } from '../lib/appVersion';
import { formatDateFr, formatMoroccanGrade, indexToLetter } from '../lib/sanitize';
import { IOSInstallHint } from './IOSInstallHint';
import { GlassSheet } from './GlassSheet';
import { ConfirmDialog } from './ConfirmDialog';
import { UserAvatar } from './UserAvatar';
import {
  GoalRing,
  InstallMotionIcon,
  SyncMotionIcon,
  TriSpinLoader,
  VerifyCheckIcon,
} from './MicroMotions';

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  photoURL?: string | null;
  avatarId?: AvatarPresetId;
  isAdmin: boolean;
  isOnline?: boolean;
  hasPendingSync?: boolean;
  pendingSyncCount?: number;
  pendingSyncError?: string | null;
  completedCount: number;
  totalLessons: number;
  attempts: AttemptRecord[];
  lastSyncAt: number | null;
  offlineAvailableCount: number;
  offlineLessons?: Lesson[];
  questions?: Question[];
  onOpenLesson?: (lesson: Lesson) => void;
  bookmarks?: BookmarkEntry[];
  onOpenBookmarkedPage?: (lessonId: string, page: number) => void;
  onRemoveBookmark?: (bookmarkId: string) => void;
  showDarijaLabels?: boolean;
  onToggleDarijaLabels?: () => void;
  onOpenOnboarding?: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  showArabicTips: boolean;
  onToggleArabicTips: () => void;
  largeText: boolean;
  onToggleLargeText: () => void;
  motionEnabled: boolean;
  onToggleMotion: () => void;
  hasCustomOrder?: boolean;
  onResetAllOrders?: () => void;
  syncing: boolean;
  syncConfirmed?: boolean;
  onSync: () => void;
  onUpdateProfile?: (updates: {
    displayName: string;
    track: string;
    avatarId: AvatarPresetId;
  }) => Promise<void>;
  onSignOut: () => void;
  onExportMyData?: () => void;
  onDeleteAccount?: () => Promise<void>;
  deletingAccount?: boolean;
  pwa: {
    isInstallable: boolean;
    isInstalled: boolean;
    isIOS: boolean;
    install: () => Promise<boolean>;
  };
}

const TRACK_OPTIONS = ['IPS1', 'IPS2', 'Médecine'];

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  open,
  onClose,
  profile,
  photoURL,
  avatarId = 'auto',
  isAdmin,
  isOnline = true,
  hasPendingSync = false,
  pendingSyncCount = 0,
  pendingSyncError = null,
  completedCount,
  totalLessons,
  attempts,
  lastSyncAt,
  offlineAvailableCount,
  offlineLessons = [],
  questions = [],
  onOpenLesson,
  bookmarks = [],
  onOpenBookmarkedPage,
  onRemoveBookmark,
  showDarijaLabels = false,
  onToggleDarijaLabels,
  onOpenOnboarding,
  darkMode,
  onToggleDarkMode,
  showArabicTips,
  onToggleArabicTips,
  largeText,
  onToggleLargeText,
  motionEnabled,
  onToggleMotion,
  hasCustomOrder = false,
  onResetAllOrders,
  syncing,
  syncConfirmed = false,
  onSync,
  onUpdateProfile,
  onSignOut,
  onExportMyData,
  onDeleteAccount,
  deletingAccount = false,
  pwa,
}) => {
  const [showIOS, setShowIOS] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [openPrefPicker, setOpenPrefPicker] = useState<'lang' | 'size' | null>(null);
  const [showOfflineList, setShowOfflineList] = useState(false);
  const [expandedBookmarkId, setExpandedBookmarkId] = useState<string | null>(null);
  const [storageInfo, setStorageInfo] = useState<StorageEstimateInfo | null>(null);
  const [pdfCheckBusy, setPdfCheckBusy] = useState(false);
  const [pdfCheckMsg, setPdfCheckMsg] = useState<string | null>(null);
  const [pdfReport, setPdfReport] = useState<PdfIntegrityReport | null>(null);
  const [moduleCacheToClear, setModuleCacheToClear] = useState<{
    moduleId: string;
    label: string;
    lessonIds: string[];
  } | null>(null);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [reminder, setReminder] = useState<StudyReminderPrefs>(() => readStudyReminderPrefs());
  const [reminderNote, setReminderNote] = useState<string | null>(null);

  const handleToggleReminder = async () => {
    setReminderNote(null);
    if (reminder.enabled) {
      const next = { ...reminder, enabled: false };
      setReminder(next);
      saveStudyReminderPrefs(next);
      return;
    }
    if (!supportsBrowserNotifications()) {
      setReminderNote('Notifications non supportées par ce navigateur.');
      return;
    }
    const perm = await requestReminderPermission();
    if (perm !== 'granted') {
      setReminderNote('Autorisation refusée dans le navigateur.');
      return;
    }
    const next = { ...reminder, enabled: true };
    setReminder(next);
    saveStudyReminderPrefs(next);
    setReminderNote('Rappel local activé (vérifié quand l’app est ouverte).');
  };

  const handleReminderTimeChange = (timeHHMM: string) => {
    const next = { ...reminder, timeHHMM };
    setReminder(next);
    saveStudyReminderPrefs(next);
  };

  // Inline Profile Editor state
  const [editingProfile, setEditingProfile] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftTrack, setDraftTrack] = useState('IPS1');
  const [draftAvatar, setDraftAvatar] = useState<AvatarPresetId>(avatarId);
  const [savingProfile, setSavingProfile] = useState(false);
  const [justSavedProfile, setJustSavedProfile] = useState(false);

  useEffect(() => {
    if (!open) {
      setEditingProfile(false);
      setOpenPrefPicker(null);
      setShowOfflineList(false);
      setExpandedBookmarkId(null);
      setPdfCheckMsg(null);
      return;
    }
    setDraftName(profile?.displayName || '');
    setDraftTrack(profile?.track || 'IPS1');
    setDraftAvatar(avatarId);
  }, [open, profile?.displayName, profile?.track, avatarId]);

  useEffect(() => {
    if (!showOfflineList) return;
    let active = true;
    void estimateDeviceStorage().then((info) => {
      if (active) setStorageInfo(info);
    });
    return () => {
      active = false;
    };
  }, [showOfflineList, offlineAvailableCount]);

  const offlineByModule = React.useMemo(() => {
    const groups = new Map<string, { moduleId: string; label: string; lessonIds: string[] }>();
    for (const l of offlineLessons) {
      const key = l.moduleId || 'autres';
      const label = l.moduleTitle || l.moduleId || 'Autres';
      const entry = groups.get(key) || { moduleId: key, label, lessonIds: [] };
      entry.lessonIds.push(l.id);
      groups.set(key, entry);
    }
    return Array.from(groups.values());
  }, [offlineLessons]);

  const handleCheckOfflinePdfs = async () => {
    setPdfCheckBusy(true);
    setPdfCheckMsg(null);
    try {
      const ids = offlineLessons.map((l) => l.id);
      const report = await inspectCachedPdfsIntegrity(ids);
      setPdfReport(report);
      setPdfCheckMsg(
        report.totalCached === 0
          ? 'Aucun PDF en cache local.'
          : report.corruptLessonIds.length === 0
          ? `${report.validCount} PDF OK (${formatBytesCompact(report.totalBytes)}).`
          : `${report.corruptLessonIds.length} fichier(s) invalide(s) détecté(s).`
      );
    } finally {
      setPdfCheckBusy(false);
    }
  };

  const handleRemoveCorruptPdfs = async () => {
    if (!pdfReport || pdfReport.corruptLessonIds.length === 0) return;
    setPdfCheckBusy(true);
    try {
      const removed = await deleteCachedPdfsForLessons(pdfReport.corruptLessonIds);
      setPdfReport(null);
      setPdfCheckMsg(`${removed} fichier(s) invalide(s) supprimé(s).`);
    } finally {
      setPdfCheckBusy(false);
    }
  };

  const handleConfirmClearModuleCache = async () => {
    if (!moduleCacheToClear) return;
    const target = moduleCacheToClear;
    setModuleCacheToClear(null);
    await deleteCachedPdfsForLessons(target.lessonIds);
    setPdfCheckMsg(`Cache hors ligne de « ${target.label} » vidé.`);
  };

  const progressPct =
    totalLessons > 0 ? Math.min(100, Math.round((completedCount / totalLessons) * 100)) : 0;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateProfile || savingProfile) return;
    const cleanName = draftName.trim();
    if (!cleanName) return;

    setSavingProfile(true);
    try {
      await onUpdateProfile({
        displayName: cleanName,
        track: draftTrack,
        avatarId: draftAvatar,
      });
      setEditingProfile(false);
      setJustSavedProfile(true);
      window.setTimeout(() => setJustSavedProfile(false), 1800);
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <>
      <GlassSheet
        open={open}
        onClose={onClose}
        title="Profil & Préférences"
        maxWidthClass="max-w-[440px]"
      >
        <div data-section="profil" className="space-y-3.5 pb-2">
          {/* Card 1: Profile + Inline Editor */}
          <section className="mc-card p-4">
            <div className="flex items-center gap-3.5">
              <UserAvatar
                avatarId={editingProfile ? draftAvatar : avatarId}
                photoURL={photoURL}
                displayName={editingProfile ? draftName || profile?.displayName : profile?.displayName}
                initials={profile?.initials}
                sizeClass="h-14 w-14"
                roundedClass="rounded-[16px]"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="font-editorial text-lg font-bold leading-snug text-[var(--ink)] break-words">
                    {profile?.displayName || 'Étudiant'}
                  </p>
                  {isAdmin && (
                    <span className="shrink-0 rounded-[8px] bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gold-ink)]">
                      Admin
                    </span>
                  )}
                  {justSavedProfile && !editingProfile && (
                    <VerifyCheckIcon size={16} done animate />
                  )}
                </div>
                <p className="truncate text-xs text-[var(--subtle)]">{profile?.email}</p>
                <p className="mt-0.5 text-xs font-medium text-[var(--profil)]">
                  Filière {profile?.track || 'IPS1'} · UM6SS
                </p>
              </div>

              {onUpdateProfile && (
                <button
                  type="button"
                  onClick={() => setEditingProfile((prev) => !prev)}
                  aria-label={editingProfile ? 'Fermer l’édition du profil' : 'Modifier mon profil'}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] text-[var(--profil)] transition hover:border-[var(--profil)]/60 active:scale-95"
                >
                  {editingProfile ? <X className="h-4 w-4" strokeWidth={1.8} /> : <Pencil className="h-4 w-4" strokeWidth={1.8} />}
                </button>
              )}
            </div>

            {/* Inline Profile Editor */}
            {editingProfile && onUpdateProfile && (
              <form
                onSubmit={(e) => void handleSaveProfile(e)}
                className="mt-4 space-y-3 border-t border-[var(--outline)] pt-3.5"
              >
                <div>
                  <label className="mb-1.5 block text-[11px] font-semibold text-[var(--subtle)]">
                    Avatar du profil
                  </label>
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                    {photoURL && (
                      <button
                        type="button"
                        onClick={() => setDraftAvatar('auto')}
                        title="Photo Google"
                        className={`flex flex-col items-center gap-1 rounded-[12px] border p-1.5 transition ${
                          draftAvatar === 'auto'
                            ? 'border-[var(--profil)] bg-[var(--profil-soft)]'
                            : 'border-[var(--outline)] bg-[var(--bg)] hover:border-[var(--profil)]/50'
                        }`}
                      >
                        <UserAvatar
                          avatarId="auto"
                          photoURL={photoURL}
                          displayName={profile?.displayName}
                          sizeClass="h-8 w-8"
                          roundedClass="rounded-lg"
                        />
                        <span className="text-[10px] font-semibold text-[var(--ink)]">Google</span>
                      </button>
                    )}

                    {AVATAR_PRESETS.map((preset) => {
                      const active =
                        draftAvatar === preset.id ||
                        (!photoURL && draftAvatar === 'auto' && preset.id === 'scholar');
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setDraftAvatar(preset.id)}
                          title={preset.label}
                          className={`flex flex-col items-center gap-1 rounded-[12px] border p-1.5 transition ${
                            active
                              ? 'border-[var(--profil)] bg-[var(--profil-soft)]'
                              : 'border-[var(--outline)] bg-[var(--bg)] hover:border-[var(--profil)]/50'
                          }`}
                        >
                          <UserAvatar
                            avatarId={preset.id}
                            initials={profile?.initials}
                            displayName={preset.label}
                            sizeClass="h-8 w-8"
                            roundedClass="rounded-lg"
                          />
                          <span className="truncate max-w-full text-[10px] font-semibold text-[var(--ink)]">
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="mc-profile-name"
                    className="mb-1 block text-[11px] font-semibold text-[var(--subtle)]"
                  >
                    Nom affiché
                  </label>
                  <input
                    id="mc-profile-name"
                    type="text"
                    maxLength={60}
                    required
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onFocus={(e) => {
                      const el = e.currentTarget;
                      window.setTimeout(() => {
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }, 220);
                    }}
                    placeholder="Votre prénom et nom"
                    className="min-h-[42px] w-full rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] px-3 text-sm font-medium text-[var(--ink)] outline-none transition focus:border-[var(--profil)]"
                  />
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-[var(--subtle)]">
                    Filière
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {TRACK_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setDraftTrack(opt)}
                        className={`min-h-[38px] rounded-[12px] border text-xs font-semibold transition ${
                          draftTrack === opt
                            ? 'border-[var(--profil)] bg-[var(--profil)] text-white dark:text-[#0E1511]'
                            : 'border-[var(--outline)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--profil)]/50'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingProfile(false)}
                    className="min-h-[40px] rounded-[12px] px-3.5 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--surface-variant)]"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={savingProfile || !draftName.trim()}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-[12px] bg-[var(--profil)] px-4 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-55 dark:text-[#0E1511]"
                  >
                    {savingProfile && <TriSpinLoader size={15} />}
                    <span>Enregistrer</span>
                  </button>
                </div>
              </form>
            )}

            <div className="mt-3.5 grid grid-cols-3 gap-2.5 border-t border-[var(--outline)] pt-3.5">
              <div className="flex items-center gap-2">
                <GoalRing
                  size={24}
                  percent={progressPct}
                  className={progressPct >= 100 ? 'text-[var(--success)]' : 'text-[var(--profil)]'}
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[var(--subtle)]">Leçons</p>
                  <p className="font-mono-num text-sm font-semibold text-[var(--ink)] tabular-nums">
                    {completedCount}
                    <span className="text-[11px] font-normal text-[var(--subtle)]">
                      /{totalLessons}
                    </span>
                  </p>
                </div>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[var(--subtle)]">Séries terminées</p>
                <p className="mt-0.5 font-mono-num text-sm font-semibold text-[var(--ink)] tabular-nums">
                  {attempts.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOfflineList((v) => !v)}
                className="rounded-[10px] p-1 -m-1 text-left transition hover:bg-[var(--surface-variant)]/60"
              >
                <p className="text-[11px] font-medium text-[var(--profil)] underline decoration-dotted">
                  Cours hors ligne
                </p>
                <p className="mt-0.5 font-mono-num text-sm font-semibold text-[var(--ink)] tabular-nums">
                  {offlineAvailableCount}
                  <span className="text-[11px] font-normal text-[var(--subtle)]">
                    /{totalLessons}
                  </span>
                </p>
              </button>
            </div>

            {showOfflineList && (
              <div className="mt-3 space-y-2.5 border-t border-[var(--outline)] pt-2.5">
                {/* Device storage usage */}
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--subtle)]">Espace utilisé sur l’appareil</span>
                  <span className="font-mono-num font-semibold text-[var(--ink)] tabular-nums">
                    {storageInfo?.supported
                      ? `${formatBytesCompact(storageInfo.usageBytes)} / ${formatBytesCompact(storageInfo.quotaBytes)}`
                      : 'Non estimé'}
                  </span>
                </div>

                {/* Integrity check button */}
                {offlineLessons.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={pdfCheckBusy}
                      onClick={() => void handleCheckOfflinePdfs()}
                      className="rounded-[10px] border border-[var(--outline)] bg-[var(--bg)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink)] disabled:opacity-50"
                    >
                      {pdfCheckBusy ? 'Vérification…' : 'Vérifier les PDF'}
                    </button>
                    {pdfReport && pdfReport.corruptLessonIds.length > 0 && (
                      <button
                        type="button"
                        disabled={pdfCheckBusy}
                        onClick={() => void handleRemoveCorruptPdfs()}
                        className="rounded-[10px] bg-[var(--mistake-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--mistake)] disabled:opacity-50"
                      >
                        Retirer {pdfReport.corruptLessonIds.length} invalide(s)
                      </button>
                    )}
                    {pdfCheckMsg && (
                      <span className="text-[11px] text-[var(--muted)]">{pdfCheckMsg}</span>
                    )}
                  </div>
                )}

                {/* Per-module cache deletion */}
                {offlineByModule.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--subtle)]">
                      Libérer l’espace par module
                    </p>
                    {offlineByModule.map((grp) => (
                      <div
                        key={grp.moduleId}
                        className="flex items-center justify-between gap-2 rounded-[10px] bg-[var(--bg)] px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="min-w-0 truncate font-medium text-[var(--ink)]">
                          {grp.label} ({grp.lessonIds.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setModuleCacheToClear(grp)}
                          className="shrink-0 font-semibold text-[var(--mistake)] hover:underline"
                        >
                          Supprimer cache
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="max-h-40 space-y-1 overflow-y-auto">
                  {offlineLessons.length === 0 ? (
                    <p className="text-xs text-[var(--subtle)]">
                      Aucun PDF enregistré hors ligne pour le moment.
                    </p>
                  ) : (
                    offlineLessons.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          onOpenLesson?.(l);
                          onClose();
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-start text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-variant)]/60"
                      >
                        <span className="min-w-0 truncate">{l.title}</span>
                        <span className="shrink-0 text-[10px] font-semibold text-[var(--cours)]">
                          Ouvrir
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Card 1a: Saved Bookmarks (Pages & Hard Questions) */}
          {bookmarks.length > 0 && (
            <section className="mc-card overflow-hidden">
              <div className="flex items-center justify-between px-4 pt-3.5 pb-1.5">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--subtle)]">
                  <Bookmark className="h-3.5 w-3.5 text-[var(--profil)]" strokeWidth={1.8} />
                  <span>Favoris enregistrés</span>
                </h3>
                <span className="font-mono-num text-[11px] font-semibold text-[var(--subtle)] tabular-nums">
                  {bookmarks.length}
                </span>
              </div>
              <div className="divide-y divide-[var(--outline)]">
                {bookmarks.map((bm) => (
                  <div key={bm.id} className="px-4 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      {bm.kind === 'page' ? (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenBookmarkedPage?.(bm.lessonId, bm.page);
                            onClose();
                          }}
                          className="min-w-0 flex-1 text-start"
                        >
                          <p className="truncate text-[13px] font-semibold text-[var(--ink)]">
                            {bm.lessonTitle}
                          </p>
                          <p className="text-[11px] font-medium text-[var(--profil)]">
                            Page {bm.page} · Ouvrir →
                          </p>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBookmarkId((prev) => (prev === bm.id ? null : bm.id))
                          }
                          className="min-w-0 flex-1 text-start"
                        >
                          <p className="line-clamp-2 text-[12.5px] font-semibold text-[var(--ink)]">
                            {bm.prompt}
                          </p>
                          <p className="text-[11px] text-[var(--subtle)]">
                            {bm.lessonTitle || bm.moduleTitle || 'Question'} · Voir la correction
                          </p>
                        </button>
                      )}
                      {onRemoveBookmark && (
                        <button
                          type="button"
                          onClick={() => onRemoveBookmark(bm.id)}
                          aria-label="Retirer des favoris"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--subtle)] hover:text-[var(--mistake)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                        </button>
                      )}
                    </div>
                    {bm.kind === 'question' && expandedBookmarkId === bm.id && (() => {
                      const foundQ = questions.find((q) => q.id === bm.questionId);
                      return (
                        <div className="mt-2 space-y-1.5 rounded-[12px] bg-[var(--bg)] p-2.5 text-xs">
                          {foundQ ? (
                            <>
                              <p className="font-semibold text-[var(--success)]">
                                Bonne réponse :{' '}
                                {foundQ.correctIndices
                                  .map((i) => `${indexToLetter(i)} (${foundQ.options[i] || ''})`)
                                  .join(', ')}
                              </p>
                              {foundQ.explanation && (
                                <p className="whitespace-pre-line text-[var(--muted)]">
                                  {foundQ.explanation}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-[var(--subtle)]">
                              Correction indisponible hors ligne pour cette question.
                            </p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Card 1b: Real Series History (no fabricated records) */}
          <section className="mc-card overflow-hidden">
            <div className="flex items-center justify-between px-4 pt-3.5 pb-1.5">
              <h3 className="text-xs font-semibold text-[var(--subtle)]">
                Historique des séries
              </h3>
              {attempts.length > 0 && (
                <span className="font-mono-num text-[11px] font-semibold text-[var(--subtle)] tabular-nums">
                  {attempts.length}
                </span>
              )}
            </div>

            {attempts.length === 0 ? (
              <p className="px-4 pt-1 pb-3.5 text-xs text-[var(--subtle)]">
                Pas encore de tentative enregistrée.
              </p>
            ) : (
              <div className="divide-y divide-[var(--outline)]">
                {attempts.slice(0, 8).map((att) => {
                  const dateLabel = formatDateFr(att.createdAt);
                  const pct = att.total > 0 ? Math.round((att.score / att.total) * 100) : 0;
                  return (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-[var(--ink)]">
                          {att.title}
                        </p>
                        <p className="text-[11px] text-[var(--subtle)]">
                          {dateLabel || 'Date non enregistrée'}
                        </p>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <p className="font-mono-num text-xs font-bold text-[var(--ink)]">
                          {formatMoroccanGrade(att.score, att.total)}
                        </p>
                        <p
                          className={`font-mono-num text-[11px] font-semibold ${
                            pct >= 60
                              ? 'text-[var(--success)]'
                              : pct >= 40
                              ? 'text-[var(--warning)]'
                              : 'text-[var(--mistake)]'
                          }`}
                        >
                          {att.score}/{att.total}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Card 2: Appearance, Language & Reading */}
          <section className="mc-card overflow-hidden">
            <div className="px-4 pt-3.5 pb-1.5">
              <h3 className="text-xs font-semibold text-[var(--subtle)]">
                Apparence & lecture
              </h3>
            </div>

            {/* Dark mode */}
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
            >
              <div className="flex items-center gap-3">
                {darkMode ? (
                  <Moon className="h-[18px] w-[18px] text-[var(--profil)]" strokeWidth={1.8} />
                ) : (
                  <Sun className="h-[18px] w-[18px] text-[var(--warning)]" strokeWidth={1.8} />
                )}
                <div>
                  <p className="text-sm font-medium text-[var(--ink)]">Mode sombre</p>
                  <p className="text-xs text-[var(--subtle)]">
                    {darkMode ? 'Ardoise forêt' : 'Papier chaud'}
                  </p>
                </div>
              </div>
              <span
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 ${
                  darkMode ? 'bg-[var(--profil)]' : 'bg-[var(--outline)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 ${
                    darkMode ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            <div className="mx-4 border-t border-[var(--outline)]" />

            {/* Language / Arabic explanations expandable choice selector */}
            <button
              type="button"
              onClick={() => setOpenPrefPicker((prev) => (prev === 'lang' ? null : 'lang'))}
              aria-expanded={openPrefPicker === 'lang'}
              className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
            >
              <div className="flex items-center gap-3">
                <Globe className="h-[18px] w-[18px] shrink-0 text-[var(--profil)]" strokeWidth={1.8} />
                <div>
                  <p className="text-sm font-medium text-[var(--ink)]">Langue des explications</p>
                  <p className="text-xs text-[var(--subtle)]">
                    {showArabicTips ? 'Français + astuces العربية' : 'Français uniquement'}
                  </p>
                </div>
              </div>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="rounded-[8px] bg-[var(--surface-variant)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]">
                  {showArabicTips ? 'FR + AR' : 'FR'}
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[var(--subtle)] transition-transform ${
                    openPrefPicker === 'lang' ? 'rotate-180' : ''
                  }`}
                  strokeWidth={1.8}
                />
              </span>
            </button>
            {openPrefPicker === 'lang' && (
              <div className="space-y-1 border-t border-[var(--outline)] bg-[var(--bg)] px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (!showArabicTips) onToggleArabicTips();
                    setOpenPrefPicker(null);
                  }}
                  className={`flex min-h-[42px] w-full items-center justify-between rounded-[12px] px-3 text-xs font-semibold transition ${
                    showArabicTips
                      ? 'bg-[var(--profil-soft)] text-[var(--profil)]'
                      : 'text-[var(--ink)] hover:bg-[var(--surface)]'
                  }`}
                >
                  <span>Français + astuces العربية (FR + AR)</span>
                  {showArabicTips && <Check className="h-4 w-4 shrink-0" strokeWidth={2} />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (showArabicTips) onToggleArabicTips();
                    setOpenPrefPicker(null);
                  }}
                  className={`flex min-h-[42px] w-full items-center justify-between rounded-[12px] px-3 text-xs font-semibold transition ${
                    !showArabicTips
                      ? 'bg-[var(--profil-soft)] text-[var(--profil)]'
                      : 'text-[var(--ink)] hover:bg-[var(--surface)]'
                  }`}
                >
                  <span>Français uniquement (FR)</span>
                  {!showArabicTips && <Check className="h-4 w-4 shrink-0" strokeWidth={2} />}
                </button>
              </div>
            )}

            <div className="mx-4 border-t border-[var(--outline)]" />

            {/* Reading Text Size expandable choice selector */}
            <button
              type="button"
              onClick={() => setOpenPrefPicker((prev) => (prev === 'size' ? null : 'size'))}
              aria-expanded={openPrefPicker === 'size'}
              className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
            >
              <div className="flex items-center gap-3">
                <Type className="h-[18px] w-[18px] shrink-0 text-[var(--profil)]" strokeWidth={1.8} />
                <div>
                  <p className="text-sm font-medium text-[var(--ink)]">Taille du texte</p>
                  <p className="text-xs text-[var(--subtle)]">
                    {largeText ? 'Confort + (agrandi)' : 'Standard'}
                  </p>
                </div>
              </div>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="rounded-[8px] bg-[var(--surface-variant)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]">
                  {largeText ? 'Grand' : 'Normal'}
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[var(--subtle)] transition-transform ${
                    openPrefPicker === 'size' ? 'rotate-180' : ''
                  }`}
                  strokeWidth={1.8}
                />
              </span>
            </button>
            {openPrefPicker === 'size' && (
              <div className="space-y-1 border-t border-[var(--outline)] bg-[var(--bg)] px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (largeText) onToggleLargeText();
                    setOpenPrefPicker(null);
                  }}
                  className={`flex min-h-[42px] w-full items-center justify-between rounded-[12px] px-3 text-xs font-semibold transition ${
                    !largeText
                      ? 'bg-[var(--profil-soft)] text-[var(--profil)]'
                      : 'text-[var(--ink)] hover:bg-[var(--surface)]'
                  }`}
                >
                  <span>Standard (Normal)</span>
                  {!largeText && <Check className="h-4 w-4 shrink-0" strokeWidth={2} />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!largeText) onToggleLargeText();
                    setOpenPrefPicker(null);
                  }}
                  className={`flex min-h-[42px] w-full items-center justify-between rounded-[12px] px-3 text-xs font-semibold transition ${
                    largeText
                      ? 'bg-[var(--profil-soft)] text-[var(--profil)]'
                      : 'text-[var(--ink)] hover:bg-[var(--surface)]'
                  }`}
                >
                  <span>Confort + (agrandi)</span>
                  {largeText && <Check className="h-4 w-4 shrink-0" strokeWidth={2} />}
                </button>
              </div>
            )}

            {onToggleDarijaLabels && (
              <>
                <div className="mx-4 border-t border-[var(--outline)]" />
                <button
                  type="button"
                  onClick={onToggleDarijaLabels}
                  className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                >
                  <div className="flex items-center gap-3">
                    <BookOpen className="h-[18px] w-[18px] text-[var(--profil)]" strokeWidth={1.8} />
                    <div>
                      <p className="text-sm font-medium text-[var(--ink)]">Noms en darija</p>
                      <p className="text-xs text-[var(--subtle)]">
                        {showDarijaLabels
                          ? 'Cours / الدروس · Exercices / التمارين'
                          : 'Libellés français uniquement'}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 ${
                      showDarijaLabels ? 'bg-[var(--profil)]' : 'bg-[var(--outline)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 ${
                        showDarijaLabels ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </>
            )}

            <div className="mx-4 border-t border-[var(--outline)]" />

            {/* Respectful Opt-in Daily Study Reminder (local browser notification only) */}
            <div className="px-4 py-2.5">
              <button
                type="button"
                onClick={() => void handleToggleReminder()}
                className="flex min-h-[46px] w-full items-center justify-between text-left"
              >
                <div className="flex items-center gap-3">
                  <Bell className="h-[18px] w-[18px] text-[var(--profil)]" strokeWidth={1.8} />
                  <div>
                    <p className="text-sm font-medium text-[var(--ink)]">Rappel d’étude (optionnel)</p>
                    <p className="text-xs text-[var(--subtle)]">
                      {reminder.enabled
                        ? `Notification locale vers ${reminder.timeHHMM}`
                        : 'Désactivé par défaut'}
                    </p>
                  </div>
                </div>
                <span
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 ${
                    reminder.enabled ? 'bg-[var(--profil)]' : 'bg-[var(--outline)]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 ${
                      reminder.enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
              {reminder.enabled && (
                <div className="mt-2 flex items-center justify-between gap-2 pl-8 text-xs">
                  <label htmlFor="mc-reminder-time" className="text-[var(--muted)]">
                    Heure souhaitée
                  </label>
                  <input
                    id="mc-reminder-time"
                    type="time"
                    value={reminder.timeHHMM}
                    onChange={(e) => handleReminderTimeChange(e.target.value)}
                    className="rounded-[8px] border border-[var(--outline)] bg-[var(--bg)] px-2 py-1 text-xs font-medium text-[var(--ink)]"
                  />
                </div>
              )}
              {reminderNote && (
                <p className="mt-1 pl-8 text-[11px] text-[var(--subtle)]">{reminderNote}</p>
              )}
            </div>

            <div className="mx-4 border-t border-[var(--outline)]" />

            {/* Motion effects */}
            <button
              type="button"
              onClick={onToggleMotion}
              className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
            >
              <div className="flex items-center gap-3">
                <Sparkles className="h-[18px] w-[18px] text-[var(--profil)]" strokeWidth={1.8} />
                <div>
                  <p className="text-sm font-medium text-[var(--ink)]">Animations fluides</p>
                  <p className="text-xs text-[var(--subtle)]">
                    {motionEnabled ? 'Activées' : 'Réduites'}
                  </p>
                </div>
              </div>
              <span
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 ${
                  motionEnabled ? 'bg-[var(--profil)]' : 'bg-[var(--outline)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 ${
                    motionEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            {hasCustomOrder && onResetAllOrders && (
              <>
                <div className="mx-4 border-t border-[var(--outline)]" />
                <button
                  type="button"
                  onClick={onResetAllOrders}
                  className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                >
                  <div className="flex items-center gap-3">
                    <ArrowUpDown className="h-[18px] w-[18px] text-[var(--profil)]" strokeWidth={1.8} />
                    <div>
                      <p className="text-sm font-medium text-[var(--ink)]">
                        Ordre personnalisé
                      </p>
                      <p className="text-xs text-[var(--subtle)]">
                        Rétablir l’ordre par défaut des cours
                      </p>
                    </div>
                  </div>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded-[8px] bg-[var(--profil-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--profil)]">
                      Réinitialiser
                    </span>
                    <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" strokeWidth={1.8} />
                  </span>
                </button>
              </>
            )}
          </section>

          {/* Card 3: Actions */}
          <section className="mc-card overflow-hidden">
            <div className="px-4 pt-3.5 pb-1.5">
              <h3 className="text-xs font-semibold text-[var(--subtle)]">Compte & synchronisation</h3>
            </div>

            {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (pwa.isInstallable) {
                      void pwa.install();
                    } else {
                      setShowIOS(true);
                    }
                  }}
                  className="flex min-h-[52px] w-full items-center gap-3 bg-[var(--gold-soft)]/50 px-4 py-2.5 text-left text-sm font-semibold text-[var(--gold-ink)] transition hover:bg-[var(--gold-soft)]"
                >
                  {pwa.isInstallable ? (
                    <InstallMotionIcon size={18} status="idle" />
                  ) : (
                    <Smartphone className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
                  )}
                  <span>
                    {pwa.isInstallable
                      ? 'Installer l’application (PWA)'
                      : 'Guide d’installation iPhone / iPad'}
                  </span>
                </button>
                <div className="mx-4 border-t border-[var(--outline)]" />
              </>
            )}

            {onOpenOnboarding && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOnboarding();
                  }}
                  className="flex min-h-[52px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                >
                  <div className="flex items-center gap-3">
                    <HelpCircle className="h-[18px] w-[18px] text-[var(--profil)]" strokeWidth={1.8} />
                    <span className="text-sm font-medium text-[var(--ink)]">
                      Comment utiliser l’application ?
                    </span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" strokeWidth={1.8} />
                </button>
                <div className="mx-4 border-t border-[var(--outline)]" />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                onSync();
                onClose();
              }}
              disabled={syncing}
              className="flex min-h-[58px] w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)] disabled:opacity-60"
            >
              <SyncMotionIcon
                size={18}
                syncing={syncing}
                confirmed={syncConfirmed && isOnline && !hasPendingSync}
                className="text-[var(--profil)]"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[var(--ink)]">
                  {syncing
                    ? 'Synchronisation…'
                    : !isOnline
                    ? pendingSyncCount > 0
                      ? `Hors ligne · ${pendingSyncCount} action(s) en file`
                      : 'Hors ligne'
                    : pendingSyncCount > 0
                    ? `${pendingSyncCount} action(s) en attente de sync`
                    : hasPendingSync
                    ? 'Progression non synchronisée'
                    : lastSyncAt
                    ? 'Synchronisé'
                    : 'Synchroniser les données'}
                </p>
                <p className="text-[11px] text-[var(--subtle)]">
                  {pendingSyncError
                    ? `Dernier essai : ${pendingSyncError}`
                    : lastSyncAt
                    ? `Dernière sync : ${new Date(lastSyncAt).toLocaleString('fr-FR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : 'Pas encore synchronisé'}
                </p>
              </div>
            </button>

            {onExportMyData && (
              <>
                <div className="mx-4 border-t border-[var(--outline)]" />
                <button
                  type="button"
                  onClick={onExportMyData}
                  className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                >
                  <Download className="h-[18px] w-[18px] shrink-0 text-[var(--profil)]" strokeWidth={1.8} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[var(--ink)]">Exporter mes données</p>
                    <p className="text-[11px] text-[var(--subtle)]">
                      Progression, tentatives, favoris et erreurs (.json)
                    </p>
                  </div>
                </button>
              </>
            )}

            <div className="mx-4 border-t border-[var(--outline)]" />

            <p className="px-4 py-2.5 text-[11px] leading-relaxed text-[var(--subtle)]">
              Connexion sécurisée via Google : le mot de passe se gère directement depuis votre compte Google.
            </p>

            <div className="mx-4 border-t border-[var(--outline)]" />

            <button
              type="button"
              onClick={() => setConfirmSignOut(true)}
              className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2.5 text-start text-sm font-semibold text-[var(--mistake)] transition hover:bg-[var(--mistake-soft)]/60"
            >
              <LogOut className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
              <span>Se déconnecter</span>
            </button>

            {onDeleteAccount && (
              <>
                <div className="mx-4 border-t border-[var(--outline)]" />
                <button
                  type="button"
                  disabled={deletingAccount}
                  onClick={() => setConfirmDeleteAccount(true)}
                  className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2.5 text-start text-sm font-semibold text-[var(--mistake)] transition hover:bg-[var(--mistake-soft)]/60 disabled:opacity-55"
                >
                  <Trash2 className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
                  <span>{deletingAccount ? 'Suppression…' : 'Supprimer mon compte'}</span>
                </button>
              </>
            )}
            <div className="mx-4 border-t border-[var(--outline)]" />

            {/* Short honest Privacy Policy */}
            <button
              type="button"
              onClick={() => setShowPrivacy((v) => !v)}
              aria-expanded={showPrivacy}
              className="flex min-h-[50px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
            >
              <div className="flex items-center gap-3">
                <Shield className="h-[18px] w-[18px] shrink-0 text-[var(--profil)]" strokeWidth={1.8} />
                <span className="text-sm font-medium text-[var(--ink)]">Confidentialité & données</span>
              </div>
              <ChevronDown
                className={`h-4 w-4 text-[var(--subtle)] transition-transform ${
                  showPrivacy ? 'rotate-180' : ''
                }`}
                strokeWidth={1.8}
              />
            </button>
            {showPrivacy && (
              <div className="space-y-1.5 border-t border-[var(--outline)] bg-[var(--bg)] px-4 py-3 text-[11px] leading-relaxed text-[var(--muted)]">
                <p>
                  <strong className="font-semibold text-[var(--ink)]">Connexion :</strong> Google
                  fournit votre nom, e-mail et photo. L’application ne stocke aucun mot de passe.
                </p>
                <p>
                  <strong className="font-semibold text-[var(--ink)]">Données conservées :</strong>{' '}
                  filière, leçons terminées, scores QCM, progression privée (non visible par les
                  autres étudiants) et signalements éventuels envoyés à l’Admin.
                </p>
                <p>
                  <strong className="font-semibold text-[var(--ink)]">Engagement :</strong> aucune
                  publicité, aucun suivi tiers, aucune revente. Export JSON et suppression définitive
                  disponibles juste au-dessus.
                </p>
              </div>
            )}
          </section>

          <p className="hidden text-center text-[11px] text-[var(--subtle)] lg:block">
            Raccourcis clavier : Alt+1 Cours · Alt+2 Exercices · Alt+3 Polycop · 1–5 choix · ↑/↓ question
          </p>

          <p className="pt-1 text-center text-[11px] font-medium text-[var(--subtle)]">
            Mon Cahier IPS1 · Version {APP_VERSION_NAME}
          </p>
        </div>
      </GlassSheet>

      <ConfirmDialog
        open={confirmSignOut}
        title="Se déconnecter ?"
        description={
          <p>
            Votre session{' '}
            <strong className="font-semibold text-[var(--ink)]">
              « {profile?.email || profile?.displayName || 'Mon Cahier'} »
            </strong>{' '}
            sera fermée sur cet appareil. Votre progression locale et vos cours hors ligne seront conservés.
          </p>
        }
        safeLabel="Annuler"
        confirmLabel="Se déconnecter"
        intent="destructive"
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={() => {
          setConfirmSignOut(false);
          onClose();
          onSignOut();
        }}
      />

      <ConfirmDialog
        open={confirmDeleteAccount}
        title="Supprimer mon compte ?"
        description={
          <div className="space-y-2 text-sm">
            <p>
              Cette action supprime définitivement votre profil{' '}
              <strong className="font-semibold text-[var(--ink)]">
                « {profile?.email || profile?.displayName || 'Mon Cahier'} »
              </strong>
              , vos tentatives enregistrées, votre progression en ligne et vos données locales de ce compte sur cet appareil.
            </p>
            <p className="text-xs text-[var(--subtle)]">
              Connexion Internet requise. Si Google demande une reconnexion récente, vos données locales ne seront pas effacées.
            </p>
          </div>
        }
        safeLabel="Annuler"
        confirmLabel="Supprimer définitivement"
        intent="destructive"
        busy={deletingAccount}
        onCancel={() => setConfirmDeleteAccount(false)}
        onConfirm={() => {
          setConfirmDeleteAccount(false);
          void onDeleteAccount?.();
        }}
      />

      <ConfirmDialog
        open={Boolean(moduleCacheToClear)}
        title="Supprimer les PDF hors ligne de ce module ?"
        description={
          moduleCacheToClear ? (
            <p>
              Les {moduleCacheToClear.lessonIds.length} PDF en cache du module{' '}
              <strong className="font-semibold text-[var(--ink)]">
                « {moduleCacheToClear.label} »
              </strong>{' '}
              seront retirés de cet appareil. Votre progression, vos leçons en ligne et vos QCM ne sont pas touchés.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Supprimer le cache"
        intent="destructive"
        onCancel={() => setModuleCacheToClear(null)}
        onConfirm={() => void handleConfirmClearModuleCache()}
      />

      {showIOS && <IOSInstallHint onClose={() => setShowIOS(false)} />}
    </>
  );
};
