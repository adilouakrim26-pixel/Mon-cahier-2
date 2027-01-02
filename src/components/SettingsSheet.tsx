import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Bell,
  Bookmark,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Globe,
  HardDrive,
  HelpCircle,
  Languages,
  LogOut,
  Moon,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  Type,
} from 'lucide-react';
import { useLanguage } from '../hooks/useLanguage';
import type { AppLang } from '../lib/i18n';
import type { AttemptRecord, Lesson, Question, UserProfile } from '../types';
import { DEFAULT_TRACK, normalizeTrack, TRACK_OPTIONS } from '../lib/tracks';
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
  type StorageEstimateInfo,
} from '../lib/localCache';
import { APP_VERSION_NAME } from '../lib/appVersion';
import { formatNumericDateTime, indexToLetter } from '../lib/sanitize';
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
  initialSubView?: 'main' | 'profile';
  onClose: () => void;
  profile: UserProfile | null;
  photoURL?: string | null;
  customPhotoUrl?: string | null;
  onChangeCustomPhoto?: (dataUrl: string | null) => void;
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

type SettingsSubView = 'main' | 'profile' | 'offline' | 'bookmarks' | 'privacy';

interface SwitchTrackProps {
  checked: boolean;
}

const SwitchTrack: React.FC<SwitchTrackProps> = ({ checked }) => (
  <span
    aria-hidden="true"
    className={`relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full transition-colors duration-200 ${
      checked ? 'bg-[var(--primary)]' : 'bg-black/15 dark:bg-white/15'
    }`}
  >
    <span
      className={`inline-block h-[22px] w-[22px] transform rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        checked ? 'translate-x-[23px]' : 'translate-x-[3px]'
      }`}
    />
  </span>
);

const RowIcon: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span
    aria-hidden="true"
    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-black/[0.045] text-[var(--primary)] dark:bg-white/[0.07]"
  >
    {children}
  </span>
);

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  open,
  initialSubView = 'main',
  onClose,
  profile,
  photoURL,
  customPhotoUrl,
  onChangeCustomPhoto,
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
  onOpenOnboarding,
  darkMode,
  onToggleDarkMode,
  showArabicTips,
  onToggleArabicTips,
  largeText,
  onToggleLargeText,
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
  const { lang, setLang, t } = useLanguage();
  const [subView, setSubView] = useState<SettingsSubView>(initialSubView);
  const hasReturnedFromSubRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [showIOS, setShowIOS] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [expandedBookmarkId, setExpandedBookmarkId] = useState<string | null>(null);
  const [storageInfo, setStorageInfo] = useState<StorageEstimateInfo | null>(null);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const [moduleCacheToClear, setModuleCacheToClear] = useState<{
    moduleId: string;
    label: string;
    lessonIds: string[];
  } | null>(null);
  const [reminder, setReminder] = useState<StudyReminderPrefs>(() => readStudyReminderPrefs());
  const [reminderNote, setReminderNote] = useState<string | null>(null);

  // Profile sub-screen draft state
  const [draftName, setDraftName] = useState('');
  const [draftTrack, setDraftTrack] = useState(DEFAULT_TRACK);
  const [draftAvatar, setDraftAvatar] = useState<AvatarPresetId>(avatarId);
  const [savingProfile, setSavingProfile] = useState(false);
  const [justSavedProfile, setJustSavedProfile] = useState(false);

  useEffect(() => {
    if (!open) {
      setSubView('main');
      hasReturnedFromSubRef.current = false;
      setExpandedBookmarkId(null);
      setCacheNotice(null);
      setPhotoError(null);
      return;
    }
    setSubView(initialSubView);
    setDraftName(profile?.displayName || '');
    setDraftTrack(normalizeTrack(profile?.track));
    setDraftAvatar(avatarId);
  }, [open, initialSubView, profile?.displayName, profile?.track, avatarId]);

  useEffect(() => {
    if (subView !== 'offline') return;
    let active = true;
    void estimateDeviceStorage().then((info) => {
      if (active) setStorageInfo(info);
    });
    return () => {
      active = false;
    };
  }, [subView, offlineAvailableCount]);

  const offlineByModule = useMemo(() => {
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

  const handleGalleryPhotoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onChangeCustomPhoto) return;
    if (!file.type.startsWith('image/')) {
      setPhotoError(t.photoError);
      return;
    }
    setPhotoError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const size = 256;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setPhotoError(t.photoError);
            return;
          }
          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          const compressed = canvas.toDataURL('image/jpeg', 0.84);
          onChangeCustomPhoto(compressed);
        } catch {
          setPhotoError(t.photoError);
        }
      };
      img.onerror = () => setPhotoError(t.photoError);
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.onerror = () => setPhotoError(t.photoError);
    reader.readAsDataURL(file);
  };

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
  };

  const handleReminderTimeChange = (timeHHMM: string) => {
    const next = { ...reminder, timeHHMM };
    setReminder(next);
    saveStudyReminderPrefs(next);
  };

  const handleConfirmClearModuleCache = async () => {
    if (!moduleCacheToClear) return;
    const target = moduleCacheToClear;
    setModuleCacheToClear(null);
    await deleteCachedPdfsForLessons(target.lessonIds);
    setCacheNotice(`Cache hors ligne de « ${target.label} » vidé.`);
  };

  const openProfileSubView = () => {
    if (!onUpdateProfile) return;
    setDraftName(profile?.displayName || '');
    setDraftTrack(normalizeTrack(profile?.track));
    setDraftAvatar(avatarId);
    hasReturnedFromSubRef.current = false;
    setSubView('profile');
  };

  const backToMainView = () => {
    hasReturnedFromSubRef.current = true;
    setSubView('main');
  };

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
      hasReturnedFromSubRef.current = true;
      setSubView('main');
      setJustSavedProfile(true);
      window.setTimeout(() => setJustSavedProfile(false), 2000);
    } finally {
      setSavingProfile(false);
    }
  };

  const progressPct =
    totalLessons > 0 ? Math.min(100, Math.round((completedCount / totalLessons) * 100)) : 0;

  const lastSyncFormatted = lastSyncAt ? formatNumericDateTime(lastSyncAt) : '';

  const sheetTitle =
    subView === 'profile'
      ? 'Profil'
      : subView === 'offline'
      ? 'Stockage hors ligne'
      : subView === 'bookmarks'
      ? 'Favoris'
      : subView === 'privacy'
      ? 'Données & confidentialité'
      : 'Paramètres';

  return (
    <>
      <GlassSheet
        open={open}
        onClose={onClose}
        title={sheetTitle}
        maxWidthClass="max-w-[440px]"
      >
        <div data-section="profil" className="pb-2">
          {subView === 'profile' ? (
            /* ============================================================
               SUB-SCREEN: Profile Editor
               ============================================================ */
            <div key="profile-pane" className="mc-ios-push space-y-4">
              <button
                type="button"
                onClick={backToMainView}
                className="-ml-1.5 inline-flex min-h-[38px] items-center gap-1 rounded-[10px] px-1.5 text-[14px] font-semibold text-[var(--primary)] transition hover:bg-[var(--primary-soft)]/50 active:scale-95"
              >
                <ChevronLeft className="h-5 w-5 rtl:rotate-180" strokeWidth={2.1} />
                <span>Paramètres</span>
              </button>

              <div className="flex flex-col items-center rounded-[18px] border border-[var(--outline)] bg-[var(--surface)] px-4 py-5 text-center">
                <div className="relative">
                  <UserAvatar
                    avatarId={draftAvatar}
                    photoURL={photoURL}
                    customPhotoUrl={customPhotoUrl}
                    displayName={draftName.trim() || profile?.displayName}
                    initials={profile?.initials}
                    sizeClass="h-22 w-22"
                    roundedClass="rounded-full ring-2 ring-[var(--primary)]/25"
                  />
                  {onChangeCustomPhoto && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label={t.choosePhotoFromGallery}
                      className="absolute -bottom-1 -end-1 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--primary)] text-white shadow-sm transition active:scale-90 dark:text-[#06160E]"
                    >
                      <Camera className="h-3.5 w-3.5" strokeWidth={2.2} />
                    </button>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleGalleryPhotoSelected}
                />
                <p className="mt-3 font-editorial text-[18px] font-bold leading-snug text-[var(--ink)]">
                  {draftName.trim() || profile?.displayName || t.defaultStudentName}
                </p>
                <p className="mt-0.5 text-xs font-medium text-[var(--muted)]">
                  {draftTrack} · UM6SS
                </p>
                {onChangeCustomPhoto && customPhotoUrl && (
                  <button
                    type="button"
                    onClick={() => onChangeCustomPhoto(null)}
                    className="mt-2 inline-flex min-h-[34px] items-center rounded-lg px-3 text-xs font-semibold text-[var(--mistake)] transition hover:bg-[var(--mistake-soft)]"
                  >
                    {t.removePhoto}
                  </button>
                )}
                {photoError && (
                  <p className="mt-2 text-xs font-medium text-[var(--mistake)]">{photoError}</p>
                )}
              </div>

              <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
                <div className="overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)]">
                  <div className="px-4 py-3.5">
                    <label
                      htmlFor="mc-profile-name"
                      className="mb-1.5 block text-xs font-semibold text-[var(--subtle)]"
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
                      placeholder="Votre nom..."
                      className="min-h-[44px] w-full rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] px-3.5 text-[15px] font-medium text-[var(--ink)] outline-none transition focus:border-[var(--primary)]"
                    />
                  </div>

                  <div className="border-t border-[var(--outline-soft)]" />

                  <div className="px-4 py-3.5">
                    <span className="mb-2 block text-xs font-semibold text-[var(--subtle)]">
                      Filière
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {TRACK_OPTIONS.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setDraftTrack(opt)}
                          className={`min-h-[44px] rounded-[12px] border px-2.5 text-center text-[11.5px] font-bold leading-tight transition active:scale-[0.98] ${
                            draftTrack === opt
                              ? 'border-[var(--primary)] bg-[var(--primary)] text-white dark:text-[#081A10]'
                              : 'border-[var(--outline)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--primary)]/50'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-[var(--outline-soft)]" />

                  <div className="px-4 py-3.5">
                    <span className="mb-2 block text-xs font-semibold text-[var(--subtle)]">
                      Avatar
                    </span>
                    <div className="grid grid-cols-4 gap-2">
                      {photoURL && (
                        <button
                          type="button"
                          onClick={() => setDraftAvatar('auto')}
                          title="Photo Google"
                          className={`flex flex-col items-center gap-1 rounded-[12px] border p-2 transition active:scale-95 ${
                            draftAvatar === 'auto'
                              ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                              : 'border-[var(--outline)] bg-[var(--bg)]'
                          }`}
                        >
                          <UserAvatar
                            avatarId="auto"
                            photoURL={photoURL}
                            displayName={profile?.displayName}
                            sizeClass="h-9 w-9"
                            roundedClass="rounded-full"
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
                            className={`flex flex-col items-center gap-1 rounded-[12px] border p-2 transition active:scale-95 ${
                              active
                                ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                                : 'border-[var(--outline)] bg-[var(--bg)]'
                            }`}
                          >
                            <UserAvatar
                              avatarId={preset.id}
                              initials={profile?.initials}
                              displayName={preset.label}
                              sizeClass="h-9 w-9"
                              roundedClass="rounded-full"
                            />
                            <span className="max-w-full truncate text-[10px] font-semibold text-[var(--ink)]">
                              {preset.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={backToMainView}
                    className="min-h-[46px] flex-1 rounded-[13px] border border-[var(--outline)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] transition active:scale-[0.98]"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={savingProfile || !draftName.trim()}
                    className="inline-flex min-h-[46px] flex-[1.5] items-center justify-center gap-2 rounded-[13px] bg-[var(--primary)] text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-50 dark:text-[#081A10]"
                  >
                    {savingProfile && <TriSpinLoader size={16} />}
                    <span>Enregistrer</span>
                  </button>
                </div>
              </form>
            </div>
          ) : subView === 'offline' ? (
            /* ============================================================
               SUB-SCREEN: Offline Storage
               ============================================================ */
            <div key="offline-pane" className="mc-ios-push space-y-4">
              <button
                type="button"
                onClick={backToMainView}
                className="-ml-1.5 inline-flex min-h-[38px] items-center gap-1 rounded-[10px] px-1.5 text-[14px] font-semibold text-[var(--primary)] transition hover:bg-[var(--primary-soft)]/50 active:scale-95"
              >
                <ChevronLeft className="h-5 w-5 rtl:rotate-180" strokeWidth={2.1} />
                <span>Paramètres</span>
              </button>

              <section className="overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)]">
                <div className="flex items-center justify-between gap-2 px-4 py-3.5 text-xs">
                  <span className="flex items-center gap-2 text-[var(--muted)]">
                    <HardDrive className="h-4 w-4 text-[var(--primary)]" strokeWidth={1.9} />
                    <span>Espace utilisé</span>
                  </span>
                  <span className="font-mono-num font-semibold text-[var(--ink)] tabular-nums">
                    {storageInfo?.supported
                      ? `${formatBytesCompact(storageInfo.usageBytes)} / ${formatBytesCompact(storageInfo.quotaBytes)}`
                      : `${offlineLessons.length} cours`}
                  </span>
                </div>

                {cacheNotice && (
                  <p className="border-t border-[var(--outline-soft)] bg-[var(--primary-soft)]/40 px-4 py-2 text-xs font-medium text-[var(--primary)]">
                    {cacheNotice}
                  </p>
                )}

                {offlineByModule.length > 0 && (
                  <div className="divide-y divide-[var(--outline-soft)] border-t border-[var(--outline-soft)]">
                    {offlineByModule.map((grp) => (
                      <div
                        key={grp.moduleId}
                        className="flex min-h-[48px] items-center justify-between gap-3 px-4 py-2 text-xs"
                      >
                        <span className="min-w-0 truncate font-medium text-[var(--ink)]">
                          {grp.label} · {grp.lessonIds.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => setModuleCacheToClear(grp)}
                          className="shrink-0 font-semibold text-[var(--mistake)] hover:underline"
                        >
                          Vider
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="max-h-60 divide-y divide-[var(--outline-soft)] overflow-y-auto border-t border-[var(--outline-soft)]">
                  {offlineLessons.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-[var(--subtle)]">
                      Aucun cours téléchargé hors ligne pour le moment.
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
                        className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2 text-start text-xs font-medium text-[var(--ink)] transition hover:bg-[var(--surface-warm)]"
                      >
                        <span className="min-w-0 truncate">{l.title}</span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--subtle)] rtl:rotate-180" />
                      </button>
                    ))
                  )}
                </div>
              </section>
            </div>
          ) : subView === 'bookmarks' ? (
            /* ============================================================
               SUB-SCREEN: Bookmarks
               ============================================================ */
            <div key="bookmarks-pane" className="mc-ios-push space-y-4">
              <button
                type="button"
                onClick={backToMainView}
                className="-ml-1.5 inline-flex min-h-[38px] items-center gap-1 rounded-[10px] px-1.5 text-[14px] font-semibold text-[var(--primary)] transition hover:bg-[var(--primary-soft)]/50 active:scale-95"
              >
                <ChevronLeft className="h-5 w-5 rtl:rotate-180" strokeWidth={2.1} />
                <span>Paramètres</span>
              </button>

              <section className="divide-y divide-[var(--outline-soft)] overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)]">
                {bookmarks.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-[var(--subtle)]">
                    Aucun favori enregistré.
                  </p>
                ) : (
                  bookmarks.map((bm) => (
                    <div key={bm.id} className="px-4 py-3">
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
                            <p className="text-[11px] font-medium text-[var(--primary)]">
                              Page {bm.page} · Ouvrir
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
                              {bm.lessonTitle || bm.moduleTitle || 'Question'} · Correction
                            </p>
                          </button>
                        )}
                        {onRemoveBookmark && (
                          <button
                            type="button"
                            onClick={() => onRemoveBookmark(bm.id)}
                            aria-label="Retirer des favoris"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--subtle)] hover:text-[var(--mistake)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                          </button>
                        )}
                      </div>
                      {bm.kind === 'question' &&
                        expandedBookmarkId === bm.id &&
                        (() => {
                          const foundQ = questions.find((q) => q.id === bm.questionId);
                          return (
                            <div className="mt-2 space-y-1 rounded-[12px] bg-[var(--bg)] p-2.5 text-xs">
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
                                  Correction indisponible hors ligne.
                                </p>
                              )}
                            </div>
                          );
                        })()}
                    </div>
                  ))
                )}
              </section>
            </div>
          ) : subView === 'privacy' ? (
            /* ============================================================
               SUB-SCREEN: Données & Confidentialité
               ============================================================ */
            <div key="privacy-pane" className="mc-ios-push space-y-4">
              <button
                type="button"
                onClick={backToMainView}
                className="-ml-1.5 inline-flex min-h-[38px] items-center gap-1 rounded-[10px] px-1.5 text-[14px] font-semibold text-[var(--primary)] transition hover:bg-[var(--primary-soft)]/50 active:scale-95"
              >
                <ChevronLeft className="h-5 w-5 rtl:rotate-180" strokeWidth={2.1} />
                <span>Paramètres</span>
              </button>

              <section className="space-y-2 rounded-[18px] border border-[var(--outline)] bg-[var(--surface)] px-4 py-3.5 text-xs leading-relaxed text-[var(--muted)]">
                <p>
                  <strong className="font-semibold text-[var(--ink)]">Connexion Google :</strong>{' '}
                  nom, e-mail et photo uniquement. Aucun mot de passe enregistré.
                </p>
                <p>
                  <strong className="font-semibold text-[var(--ink)]">Données privées :</strong>{' '}
                  progression, séries QCM, favoris et préférences. Aucune publicité ni suivi tiers.
                </p>
              </section>

              <section className="divide-y divide-[var(--outline-soft)] overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)]">
                {onOpenOnboarding && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenOnboarding();
                    }}
                    className="flex min-h-[50px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <RowIcon>
                        <HelpCircle className="h-4 w-4" strokeWidth={1.9} />
                      </RowIcon>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        Guide de l’application
                      </span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" />
                  </button>
                )}

                {hasCustomOrder && onResetAllOrders && (
                  <button
                    type="button"
                    onClick={onResetAllOrders}
                    className="flex min-h-[50px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <RowIcon>
                        <ArrowUpDown className="h-4 w-4" strokeWidth={1.9} />
                      </RowIcon>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        Réinitialiser l’ordre des modules
                      </span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" />
                  </button>
                )}

                {onExportMyData && (
                  <button
                    type="button"
                    onClick={onExportMyData}
                    className="flex min-h-[50px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <RowIcon>
                        <Download className="h-4 w-4" strokeWidth={1.9} />
                      </RowIcon>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        Exporter mes données (.json)
                      </span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" />
                  </button>
                )}
              </section>

              {onDeleteAccount && (
                <section className="overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)]">
                  <button
                    type="button"
                    disabled={deletingAccount}
                    onClick={() => setConfirmDeleteAccount(true)}
                    className="flex min-h-[50px] w-full items-center justify-center gap-2 px-4 py-2.5 text-[14px] font-semibold text-[var(--mistake)] transition hover:bg-[var(--mistake-soft)]/50 disabled:opacity-55"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                    <span>{deletingAccount ? 'Suppression…' : 'Supprimer mon compte'}</span>
                  </button>
                </section>
              )}
            </div>
          ) : (
            /* ============================================================
               MAIN VIEW: Clean, Executive Mobile Settings
               ============================================================ */
            <div
              key="main-pane"
              className={`space-y-4 ${hasReturnedFromSubRef.current ? 'mc-ios-pop' : ''}`}
            >
              {/* 1. Account Card */}
              <section className="overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)]">
                <button
                  type="button"
                  onClick={openProfileSubView}
                  disabled={!onUpdateProfile}
                  aria-label="Modifier le profil"
                  className="group flex w-full items-center gap-3.5 px-4 py-3.5 text-start transition hover:bg-[var(--surface-warm)] active:bg-[var(--surface-variant)]/50 disabled:cursor-default"
                >
                  <UserAvatar
                    avatarId={avatarId}
                    photoURL={photoURL}
                    customPhotoUrl={customPhotoUrl}
                    displayName={profile?.displayName}
                    initials={profile?.initials}
                    sizeClass="h-13 w-13"
                    roundedClass="rounded-full"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate font-editorial text-[17.5px] font-bold leading-snug text-[var(--ink)]">
                        {profile?.displayName || 'Étudiant'}
                      </p>
                      {justSavedProfile && <VerifyCheckIcon size={15} done animate />}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
                      {normalizeTrack(profile?.track)}
                      {isAdmin ? ' · Admin' : ''}
                    </p>
                    <p className="truncate text-[11px] text-[var(--subtle)]">
                      {profile?.email || 'Compte Fermli'}
                    </p>
                  </div>
                  {onUpdateProfile && (
                    <ChevronRight
                      className="h-4.5 w-4.5 shrink-0 text-[var(--subtle)] transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180"
                      strokeWidth={1.9}
                    />
                  )}
                </button>

                {/* Crisp 3-Metric Footer */}
                <div className="grid grid-cols-3 border-t border-[var(--outline-soft)] bg-[var(--surface-warm)]/45 dark:bg-white/[0.02]">
                  <div className="flex items-center gap-2 px-3.5 py-2.5">
                    <GoalRing
                      size={20}
                      percent={progressPct}
                      className={progressPct >= 100 ? 'text-[var(--success)]' : 'text-[var(--primary)]'}
                    />
                    <div className="min-w-0">
                      <p className="text-[10.5px] text-[var(--subtle)]">Leçons</p>
                      <p className="font-mono-num text-xs font-bold text-[var(--ink)] tabular-nums">
                        {completedCount}/{totalLessons}
                      </p>
                    </div>
                  </div>

                  <div className="border-s border-[var(--outline-soft)] px-3.5 py-2.5">
                    <p className="text-[10.5px] text-[var(--subtle)]">Séries</p>
                    <p className="font-mono-num text-xs font-bold text-[var(--ink)] tabular-nums">
                      {attempts.length}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSubView('offline')}
                    className="flex items-center justify-between border-s border-[var(--outline-soft)] px-3.5 py-2.5 text-start transition hover:bg-[var(--surface-variant)]/40"
                  >
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-medium text-[var(--primary)]">Hors ligne</p>
                      <p className="font-mono-num text-xs font-bold text-[var(--ink)] tabular-nums">
                        {offlineAvailableCount}/{totalLessons}
                      </p>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--subtle)] rtl:rotate-180" />
                  </button>
                </div>
              </section>

              {/* 2. Préférences (Unified Calm Controls, Zero Bloat) */}
              <div>
                <h3 className="mb-1.5 px-1.5 text-[12px] font-semibold text-[var(--subtle)]">
                  Préférences
                </h3>
                <section className="divide-y divide-[var(--outline-soft)] overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)]">
                  {/* Dark Mode */}
                  <button
                    type="button"
                    onClick={onToggleDarkMode}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <RowIcon>
                        {darkMode ? (
                          <Moon className="h-4 w-4" strokeWidth={1.9} />
                        ) : (
                          <Sun className="h-4 w-4" strokeWidth={1.9} />
                        )}
                      </RowIcon>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        Mode sombre
                      </span>
                    </div>
                    <SwitchTrack checked={darkMode} />
                  </button>

                  {/* Language Inline Segmented Control */}
                  <div className="flex min-h-[52px] items-center justify-between gap-3 px-4 py-2.5">
                    <div className="flex items-center gap-3">
                      <RowIcon>
                        <Languages className="h-4 w-4" strokeWidth={1.9} />
                      </RowIcon>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        {t.languageTitle}
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label={t.languageTitle}
                      className="inline-flex items-center gap-0.5 rounded-[10px] bg-black/[0.05] p-0.5 dark:bg-white/[0.08]"
                    >
                      {(['fr', 'ar', 'en'] as AppLang[]).map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setLang(code)}
                          className={`min-h-[32px] rounded-[8px] px-2.5 text-[11.5px] font-bold transition ${
                            lang === code
                              ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs'
                              : 'text-[var(--muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {code.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Arabic Explanations Toggle */}
                  <button
                    type="button"
                    onClick={onToggleArabicTips}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <RowIcon>
                        <Globe className="h-4 w-4" strokeWidth={1.9} />
                      </RowIcon>
                      <div>
                        <p className="text-[14px] font-medium text-[var(--ink)]">
                          Astuces en arabe
                        </p>
                        <p className="text-[11px] text-[var(--subtle)]">
                          {showArabicTips ? 'FR + العربية' : 'Français uniquement'}
                        </p>
                      </div>
                    </div>
                    <SwitchTrack checked={showArabicTips} />
                  </button>

                  {/* Large Text Toggle */}
                  <button
                    type="button"
                    onClick={onToggleLargeText}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <RowIcon>
                        <Type className="h-4 w-4" strokeWidth={1.9} />
                      </RowIcon>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        Grand texte
                      </span>
                    </div>
                    <SwitchTrack checked={largeText} />
                  </button>
                </section>
              </div>

              {/* 3. Étude & Compte */}
              <div>
                <h3 className="mb-1.5 px-1.5 text-[12px] font-semibold text-[var(--subtle)]">
                  Compte & données
                </h3>
                <section className="divide-y divide-[var(--outline-soft)] overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)]">
                  {/* Daily Study Reminder */}
                  <div className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => void handleToggleReminder()}
                      className="flex min-h-[42px] w-full items-center justify-between gap-3 text-start"
                    >
                      <div className="flex items-center gap-3">
                        <RowIcon>
                          <Bell className="h-4 w-4" strokeWidth={1.9} />
                        </RowIcon>
                        <div>
                          <p className="text-[14px] font-medium text-[var(--ink)]">
                            Rappel d’étude
                          </p>
                          <p className="text-[11px] text-[var(--subtle)]">
                            {reminder.enabled ? `Chaque jour à ${reminder.timeHHMM}` : 'Désactivé'}
                          </p>
                        </div>
                      </div>
                      <SwitchTrack checked={reminder.enabled} />
                    </button>
                    {reminder.enabled && (
                      <div className="mt-2 flex items-center justify-between gap-2 ps-11 text-xs">
                        <label htmlFor="mc-reminder-time" className="text-[var(--muted)]">
                          Heure
                        </label>
                        <input
                          id="mc-reminder-time"
                          type="time"
                          value={reminder.timeHHMM}
                          onChange={(e) => handleReminderTimeChange(e.target.value)}
                          className="rounded-[9px] border border-[var(--outline)] bg-[var(--bg)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]"
                        />
                      </div>
                    )}
                    {reminderNote && (
                      <p className="mt-1 ps-11 text-[11px] text-[var(--mistake)]">{reminderNote}</p>
                    )}
                  </div>

                  {/* Bookmarks (only if saved) */}
                  {bookmarks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSubView('bookmarks')}
                      className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)]"
                    >
                      <div className="flex items-center gap-3">
                        <RowIcon>
                          <Bookmark className="h-4 w-4" strokeWidth={1.9} />
                        </RowIcon>
                        <span className="text-[14px] font-medium text-[var(--ink)]">
                          Favoris
                        </span>
                      </div>
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--subtle)] tabular-nums">
                        <span>{bookmarks.length}</span>
                        <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                      </span>
                    </button>
                  )}

                  {/* Sync */}
                  <button
                    type="button"
                    onClick={() => {
                      onSync();
                      onClose();
                    }}
                    disabled={syncing}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)] disabled:opacity-60"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <RowIcon>
                        <SyncMotionIcon
                          size={16}
                          syncing={syncing}
                          confirmed={syncConfirmed && isOnline && !hasPendingSync}
                        />
                      </RowIcon>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium text-[var(--ink)]">
                          {syncing
                            ? 'Synchronisation…'
                            : !isOnline
                            ? pendingSyncCount > 0
                              ? `Hors ligne · ${pendingSyncCount} en attente`
                              : 'Hors ligne'
                            : pendingSyncCount > 0
                            ? `Synchroniser (${pendingSyncCount})`
                            : 'Synchroniser'}
                        </p>
                        <p className="truncate font-mono-num text-[11px] text-[var(--subtle)] tabular-nums">
                          {pendingSyncError
                            ? pendingSyncError
                            : lastSyncFormatted
                            ? lastSyncFormatted
                            : 'À jour'}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--subtle)] rtl:rotate-180" />
                  </button>

                  {/* Install App (only if not installed) */}
                  {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (pwa.isInstallable) {
                          void pwa.install();
                        } else {
                          setShowIOS(true);
                        }
                      }}
                      className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)]"
                    >
                      <div className="flex items-center gap-3">
                        <RowIcon>
                          {pwa.isInstallable ? (
                            <InstallMotionIcon size={16} status="idle" />
                          ) : (
                            <Smartphone className="h-4 w-4" strokeWidth={1.9} />
                          )}
                        </RowIcon>
                        <span className="text-[14px] font-medium text-[var(--ink)]">
                          {pwa.isInstallable
                            ? 'Installer l’application'
                            : 'Installer sur iPhone'}
                        </span>
                      </div>
                      <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" />
                    </button>
                  )}

                  {/* Privacy, Export, Guide & Account Deletion Sub-screen */}
                  <button
                    type="button"
                    onClick={() => setSubView('privacy')}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <RowIcon>
                        <Shield className="h-4 w-4" strokeWidth={1.9} />
                      </RowIcon>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        Données & confidentialité
                      </span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" />
                  </button>
                </section>
              </div>

              {/* 4. Clean Sign Out */}
              <section className="overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)]">
                <button
                  type="button"
                  onClick={() => setConfirmSignOut(true)}
                  className="flex min-h-[50px] w-full items-center justify-center gap-2 px-4 py-2.5 text-[14px] font-semibold text-[var(--mistake)] transition hover:bg-[var(--mistake-soft)]/50"
                >
                  <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                  <span>Se déconnecter</span>
                </button>
              </section>

              <p className="pt-0.5 text-center text-[11px] font-medium text-[var(--subtle)]">
                Fermli · v{APP_VERSION_NAME}
              </p>
            </div>
          )}
        </div>
      </GlassSheet>

      <ConfirmDialog
        open={confirmSignOut}
        title="Se déconnecter ?"
        description={
          <p>
            Votre session{' '}
            <strong className="font-semibold text-[var(--ink)]">
              « {profile?.email || profile?.displayName || 'Fermli'} »
            </strong>{' '}
            sera fermée sur cet appareil.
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
                « {profile?.email || profile?.displayName || 'Fermli'} »
              </strong>
              , vos résultats et votre progression.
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
        title="Supprimer le cache de ce module ?"
        description={
          moduleCacheToClear ? (
            <p>
              Les {moduleCacheToClear.lessonIds.length} cours hors ligne de{' '}
              <strong className="font-semibold text-[var(--ink)]">
                « {moduleCacheToClear.label} »
              </strong>{' '}
              seront retirés de cet appareil.
            </p>
          ) : undefined
        }
        safeLabel="Annuler"
        confirmLabel="Supprimer"
        intent="destructive"
        onCancel={() => setModuleCacheToClear(null)}
        onConfirm={() => void handleConfirmClearModuleCache()}
      />

      {showIOS && <IOSInstallHint onClose={() => setShowIOS(false)} />}
    </>
  );
};
