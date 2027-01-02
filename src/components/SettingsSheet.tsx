import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Bell,
  Bookmark,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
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
  Sparkles,
  Sun,
  Trash2,
  Type,
  UserCheck,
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
  inspectCachedPdfsIntegrity,
  type PdfIntegrityReport,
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


interface IOSSwitchProps {
  checked: boolean;
  accentClass?: string;
}

const IOSSwitch: React.FC<IOSSwitchProps> = ({
  checked,
  accentClass = 'bg-[var(--success)]',
}) => (
  <span
    aria-hidden="true"
    className={`relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full transition-colors duration-200 ${
      checked ? accentClass : 'bg-[var(--outline)]'
    }`}
  >
    <span
      className={`inline-block h-[22px] w-[22px] transform rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        checked ? 'translate-x-[23px]' : 'translate-x-[3px]'
      }`}
    />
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
  const { lang, setLang, t } = useLanguage();
  const [subView, setSubView] = useState<'main' | 'profile'>(initialSubView);
  const hasReturnedFromSubRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [showIOS, setShowIOS] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [openPrefPicker, setOpenPrefPicker] = useState<'uiLang' | 'lang' | 'size' | null>(null);
  const [showOfflineList, setShowOfflineList] = useState(false);
  const [showBookmarksList, setShowBookmarksList] = useState(false);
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
      setOpenPrefPicker(null);
      setShowOfflineList(false);
      setShowBookmarksList(false);
      setExpandedBookmarkId(null);
      setPdfCheckMsg(null);
      setPhotoError(null);
      return;
    }
    setSubView(initialSubView);
    setDraftName(profile?.displayName || '');
    setDraftTrack(normalizeTrack(profile?.track));
    setDraftAvatar(avatarId);
  }, [open, initialSubView, profile?.displayName, profile?.track, avatarId]);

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
          // Center-crop square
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

  return (
    <>
      <GlassSheet
        open={open}
        onClose={onClose}
        title={subView === 'profile' ? 'Modifier le profil' : 'Réglages'}
        maxWidthClass="max-w-[440px]"
      >
        <div data-section="profil" className="pb-2">
          {subView === 'profile' ? (
            /* ============================================================
               SUB-SCREEN: Profile Editor (Pushed cleanly like iOS Settings)
               ============================================================ */
            <div key="profile-pane" className="mc-ios-push space-y-4">
              {/* iOS-style Back Bar */}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={backToMainView}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-[10px] px-1.5 -ml-1.5 text-[14px] font-semibold text-[var(--profil)] transition hover:bg-[var(--profil-soft)]/70 active:scale-95"
                >
                  <ChevronLeft className="h-5 w-5 rtl:rotate-180" strokeWidth={2.1} />
                  <span>Réglages</span>
                </button>
              </div>

              {/* Centered Live Avatar Preview + Gallery Photo Upload */}
              <div className="flex flex-col items-center rounded-[18px] border border-[var(--outline)] bg-[var(--surface)] px-4 py-5 text-center">
                <div className="relative">
                  <UserAvatar
                    avatarId={draftAvatar}
                    photoURL={photoURL}
                    customPhotoUrl={customPhotoUrl}
                    displayName={draftName.trim() || profile?.displayName}
                    initials={profile?.initials}
                    sizeClass="h-24 w-24"
                    roundedClass="rounded-full ring-2 ring-[var(--primary)]/30"
                  />
                  {onChangeCustomPhoto && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label={t.choosePhotoFromGallery}
                      className="absolute -bottom-1 -end-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--primary)] text-white shadow-md transition active:scale-90 dark:text-[#06160E]"
                    >
                      <Camera className="h-4 w-4" strokeWidth={2.2} />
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
                <p className="mt-3 font-editorial text-[19px] font-bold leading-snug text-[var(--ink)]">
                  {draftName.trim() || profile?.displayName || t.defaultStudentName}
                </p>
                <p className="mt-0.5 text-xs font-medium text-[var(--primary)]">
                  {draftTrack} · UM6SS
                </p>
                {onChangeCustomPhoto && (
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[var(--outline)] bg-[var(--surface-warm)] px-3.5 text-xs font-semibold text-[var(--ink)] transition active:scale-95"
                    >
                      <Camera className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>{t.choosePhotoFromGallery}</span>
                    </button>
                    {customPhotoUrl && (
                      <button
                        type="button"
                        onClick={() => onChangeCustomPhoto(null)}
                        className="inline-flex min-h-[36px] items-center rounded-full px-3 text-xs font-semibold text-[var(--mistake)] transition hover:bg-[var(--mistake-soft)] active:scale-95"
                      >
                        {t.removePhoto}
                      </button>
                    )}
                  </div>
                )}
                {photoError && (
                  <p className="mt-2 text-xs font-medium text-[var(--mistake)]">{photoError}</p>
                )}
              </div>

              {/* Profile Form */}
              <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
                <div className="overflow-hidden rounded-[16px] border border-[var(--outline)] bg-[var(--surface)]">
                  {/* Display Name Row */}
                  <div className="px-4 py-3.5">
                    <label
                      htmlFor="mc-profile-name"
                      className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[var(--subtle)]"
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
                      placeholder="Choisir votre nom..."
                      className="min-h-[44px] w-full rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] px-3.5 text-[15px] font-medium text-[var(--ink)] outline-none transition focus:border-[var(--profil)]"
                    />
                  </div>

                  <div className="border-t border-[var(--outline)]" />

                  {/* Track / Filière Row */}
                  <div className="px-4 py-3.5">
                    <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wide text-[var(--subtle)]">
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
                              ? 'border-[var(--profil)] bg-[var(--profil)] text-white dark:text-[#081A10]'
                              : 'border-[var(--outline)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--profil)]/50'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-[var(--outline)]" />

                  {/* Avatar Picker Grid */}
                  <div className="px-4 py-3.5">
                    <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wide text-[var(--subtle)]">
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
                              ? 'border-[var(--profil)] bg-[var(--profil-soft)]'
                              : 'border-[var(--outline)] bg-[var(--bg)] hover:border-[var(--profil)]/50'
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
                                ? 'border-[var(--profil)] bg-[var(--profil-soft)]'
                                : 'border-[var(--outline)] bg-[var(--bg)] hover:border-[var(--profil)]/50'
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

                {/* Action Footer */}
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
                    className="inline-flex min-h-[46px] flex-[1.5] items-center justify-center gap-2 rounded-[13px] bg-[var(--profil)] text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-50 dark:text-[#140F11]"
                  >
                    {savingProfile && <TriSpinLoader size={16} />}
                    <span>Enregistrer</span>
                  </button>
                </div>
              </form>
            </div>
          ) : (
            /* ============================================================
               MAIN VIEW: Authentic iPhone-Style Grouped Settings
               ============================================================ */
            <div
              key="main-pane"
              className={`space-y-5 ${hasReturnedFromSubRef.current ? 'mc-ios-pop' : ''}`}
            >
              {/* GROUP 1: Apple ID-Style Clickable Profile Summary Row */}
              <section className="overflow-hidden rounded-[16px] border border-[var(--outline)] bg-[var(--surface)]">
                <button
                  type="button"
                  onClick={openProfileSubView}
                  disabled={!onUpdateProfile}
                  aria-label="Ouvrir le profil pour modifier le nom, la filière et l’avatar"
                  className="group flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition hover:bg-[var(--surface-warm)] active:bg-[var(--surface-variant)]/60 disabled:cursor-default"
                >
                  <UserAvatar
                    avatarId={avatarId}
                    photoURL={photoURL}
                    customPhotoUrl={customPhotoUrl}
                    displayName={profile?.displayName}
                    initials={profile?.initials}
                    sizeClass="h-14 w-14"
                    roundedClass="rounded-full"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-editorial text-[18px] font-bold leading-snug text-[var(--ink)] break-words">
                        {profile?.displayName || 'Étudiant'}
                      </p>
                      {isAdmin && (
                        <span className="shrink-0 rounded-[7px] bg-[var(--gold-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--gold-ink)]">
                          Admin
                        </span>
                      )}
                      {justSavedProfile && <VerifyCheckIcon size={16} done animate />}
                    </div>
                    <p className="truncate text-xs text-[var(--subtle)]">
                      {profile?.email || 'Compte étudiant'}
                    </p>
                    <p className="mt-0.5 text-[11.5px] font-medium text-[var(--profil)]">
                      {normalizeTrack(profile?.track)} · Profil & Nom
                    </p>
                  </div>
                  {onUpdateProfile && (
                    <span className="flex shrink-0 items-center gap-1 text-[var(--subtle)] transition-transform duration-150 group-hover:translate-x-0.5">
                      <ChevronRight className="h-5 w-5 rtl:rotate-180" strokeWidth={1.9} />
                    </span>
                  )}
                </button>

                {/* Compact Study Summary Strip */}
                <div className="grid grid-cols-3 border-t border-[var(--outline)] bg-[var(--surface-warm)]/60 dark:bg-[var(--surface-variant)]/35">
                  <div className="flex items-center gap-2 px-3.5 py-2.5">
                    <GoalRing
                      size={22}
                      percent={progressPct}
                      className={progressPct >= 100 ? 'text-[var(--success)]' : 'text-[var(--profil)]'}
                    />
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-medium text-[var(--subtle)]">Leçons</p>
                      <p className="font-mono-num text-xs font-bold text-[var(--ink)] tabular-nums">
                        {completedCount}
                        <span className="font-normal text-[var(--subtle)]">/{totalLessons}</span>
                      </p>
                    </div>
                  </div>
                  <div className="border-l border-[var(--outline)] px-3.5 py-2.5">
                    <p className="text-[10.5px] font-medium text-[var(--subtle)]">Séries</p>
                    <p className="font-mono-num text-xs font-bold text-[var(--ink)] tabular-nums">
                      {attempts.length}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowOfflineList((v) => !v)}
                    className="flex items-center justify-between border-l border-[var(--outline)] px-3.5 py-2.5 text-left transition hover:bg-[var(--surface-variant)]/50"
                  >
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-medium text-[var(--profil)]">Hors ligne</p>
                      <p className="font-mono-num text-xs font-bold text-[var(--ink)] tabular-nums">
                        {offlineAvailableCount}
                        <span className="font-normal text-[var(--subtle)]">/{totalLessons}</span>
                      </p>
                    </div>
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 text-[var(--subtle)] transition-transform ${
                        showOfflineList ? 'rotate-180' : ''
                      }`}
                      strokeWidth={1.8}
                    />
                  </button>
                </div>

                {/* Expandable Offline PDFs Drawer */}
                {showOfflineList && (
                  <div className="space-y-2.5 border-t border-[var(--outline)] bg-[var(--bg)] px-4 py-3">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 text-[var(--subtle)]">
                        <HardDrive className="h-3.5 w-3.5" strokeWidth={1.8} />
                        <span>Espace sur l’appareil</span>
                      </span>
                      <span className="font-mono-num font-semibold text-[var(--ink)] tabular-nums">
                        {storageInfo?.supported
                          ? `${formatBytesCompact(storageInfo.usageBytes)} / ${formatBytesCompact(storageInfo.quotaBytes)}`
                          : 'Non estimé'}
                      </span>
                    </div>

                    {offlineLessons.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={pdfCheckBusy}
                          onClick={() => void handleCheckOfflinePdfs()}
                          className="rounded-[10px] border border-[var(--outline)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink)] disabled:opacity-50"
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

                    {offlineByModule.length > 0 && (
                      <div className="space-y-1">
                        {offlineByModule.map((grp) => (
                          <div
                            key={grp.moduleId}
                            className="flex items-center justify-between gap-2 rounded-[10px] bg-[var(--surface)] px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="min-w-0 truncate font-medium text-[var(--ink)]">
                              {grp.label} ({grp.lessonIds.length})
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

                    <div className="max-h-36 space-y-1 overflow-y-auto">
                      {offlineLessons.length === 0 ? (
                        <p className="text-xs text-[var(--subtle)]">
                          Aucun PDF enregistré hors ligne.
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
                            className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-start text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface)]"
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

              {/* GROUP 2: Apparence & Lecture */}
              <div>
                <h3 className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--subtle)]">
                  Apparence & lecture
                </h3>
                <section className="overflow-hidden rounded-[16px] border border-[var(--outline)] bg-[var(--surface)]">
                  {/* Dark Mode */}
                  <button
                    type="button"
                    onClick={onToggleDarkMode}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-white ${
                          darkMode ? 'bg-[var(--profil)] dark:text-[#140F11]' : 'bg-[var(--warning)]'
                        }`}
                      >
                        {darkMode ? (
                          <Moon className="h-4 w-4" strokeWidth={2} />
                        ) : (
                          <Sun className="h-4 w-4" strokeWidth={2} />
                        )}
                      </span>
                      <div>
                        <p className="text-[14px] font-medium text-[var(--ink)]">Mode sombre</p>
                        <p className="text-[11.5px] text-[var(--subtle)]">
                          {darkMode ? 'Obsidienne émeraude' : 'Papier botanique'}
                        </p>
                      </div>
                    </div>
                    <IOSSwitch checked={darkMode} />
                  </button>

                  <div className="ml-[56px] border-t border-[var(--outline)]" />

                  {/* Interface Language Picker (FR / AR / EN — Arabic device defaults to FR) */}
                  <button
                    type="button"
                    onClick={() =>
                      setOpenPrefPicker((prev) => (prev === 'uiLang' ? null : 'uiLang'))
                    }
                    aria-expanded={openPrefPicker === 'uiLang'}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--violet)] text-white">
                        <Languages className="h-4 w-4" strokeWidth={2} />
                      </span>
                      <div>
                        <p className="text-[14px] font-medium text-[var(--ink)]">
                          {t.languageTitle}
                        </p>
                        <p className="text-[11px] text-[var(--subtle)]">{t.languageSubtitle}</p>
                      </div>
                    </div>
                    <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--subtle)]">
                      <span>{lang.toUpperCase()}</span>
                      <ChevronRight
                        className={`h-4 w-4 transition-transform ${
                          openPrefPicker === 'uiLang' ? 'rotate-90' : 'rtl:rotate-180'
                        }`}
                        strokeWidth={1.8}
                      />
                    </span>
                  </button>
                  {openPrefPicker === 'uiLang' && (
                    <div className="space-y-1 border-t border-[var(--outline)] bg-[var(--bg)] px-4 py-2.5">
                      {(
                        [
                          { id: 'fr', label: t.langFr },
                          { id: 'ar', label: t.langAr },
                          { id: 'en', label: t.langEn },
                        ] as { id: AppLang; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setLang(opt.id);
                            setOpenPrefPicker(null);
                          }}
                          className={`flex min-h-[40px] w-full items-center justify-between rounded-[11px] px-3 text-xs font-semibold transition ${
                            lang === opt.id
                              ? 'bg-[var(--violet-soft)] text-[var(--violet)]'
                              : 'text-[var(--ink)] hover:bg-[var(--surface)]'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {lang === opt.id && <Check className="h-4 w-4 shrink-0" strokeWidth={2.2} />}
                        </button>
                      ))}
                      <p className="px-2 pt-1 text-[10.5px] text-[var(--subtle)]">
                        {t.languageAutoNote}
                      </p>
                    </div>
                  )}

                  <div className="ml-[56px] border-t border-[var(--outline)]" />

                  {/* Language Picker */}
                  <button
                    type="button"
                    onClick={() => setOpenPrefPicker((prev) => (prev === 'lang' ? null : 'lang'))}
                    aria-expanded={openPrefPicker === 'lang'}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--exercices)] text-white dark:text-[#140F11]">
                        <Globe className="h-4 w-4" strokeWidth={2} />
                      </span>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        Explications
                      </span>
                    </div>
                    <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--subtle)]">
                      <span>{showArabicTips ? 'FR + AR' : 'FR'}</span>
                      <ChevronRight
                        className={`h-4 w-4 transition-transform ${
                          openPrefPicker === 'lang' ? 'rotate-90' : 'rtl:rotate-180'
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
                        className={`flex min-h-[40px] w-full items-center justify-between rounded-[11px] px-3 text-xs font-semibold transition ${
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
                        className={`flex min-h-[40px] w-full items-center justify-between rounded-[11px] px-3 text-xs font-semibold transition ${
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

                  <div className="ml-[56px] border-t border-[var(--outline)]" />

                  {/* Text Size Picker */}
                  <button
                    type="button"
                    onClick={() => setOpenPrefPicker((prev) => (prev === 'size' ? null : 'size'))}
                    aria-expanded={openPrefPicker === 'size'}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--polycop)] text-white dark:text-[#140F11]">
                        <Type className="h-4 w-4" strokeWidth={2} />
                      </span>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        Taille du texte
                      </span>
                    </div>
                    <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--subtle)]">
                      <span>{largeText ? 'Grand' : 'Normal'}</span>
                      <ChevronRight
                        className={`h-4 w-4 transition-transform ${
                          openPrefPicker === 'size' ? 'rotate-90' : 'rtl:rotate-180'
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
                        className={`flex min-h-[40px] w-full items-center justify-between rounded-[11px] px-3 text-xs font-semibold transition ${
                          !largeText
                            ? 'bg-[var(--profil-soft)] text-[var(--profil)]'
                            : 'text-[var(--ink)] hover:bg-[var(--surface)]'
                        }`}
                      >
                        <span>Normal (Standard)</span>
                        {!largeText && <Check className="h-4 w-4 shrink-0" strokeWidth={2} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!largeText) onToggleLargeText();
                          setOpenPrefPicker(null);
                        }}
                        className={`flex min-h-[40px] w-full items-center justify-between rounded-[11px] px-3 text-xs font-semibold transition ${
                          largeText
                            ? 'bg-[var(--profil-soft)] text-[var(--profil)]'
                            : 'text-[var(--ink)] hover:bg-[var(--surface)]'
                        }`}
                      >
                        <span>Grand (Confort +)</span>
                        {largeText && <Check className="h-4 w-4 shrink-0" strokeWidth={2} />}
                      </button>
                    </div>
                  )}

                  {onToggleDarijaLabels && (
                    <>
                      <div className="ml-[56px] border-t border-[var(--outline)]" />
                      <button
                        type="button"
                        onClick={onToggleDarijaLabels}
                        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--cours)] text-white dark:text-[#140F11]">
                            <BookOpen className="h-4 w-4" strokeWidth={2} />
                          </span>
                          <div>
                            <p className="text-[14px] font-medium text-[var(--ink)]">
                              Libellés en darija
                            </p>
                            <p className="text-[11px] text-[var(--subtle)]">
                              {showDarijaLabels ? 'FR + الدروس / التمارين' : 'Français seul'}
                            </p>
                          </div>
                        </div>
                        <IOSSwitch checked={showDarijaLabels} />
                      </button>
                    </>
                  )}

                  <div className="ml-[56px] border-t border-[var(--outline)]" />

                  {/* Fluid Motion */}
                  <button
                    type="button"
                    onClick={onToggleMotion}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--profil)] text-white dark:text-[#140F11]">
                        <Sparkles className="h-4 w-4" strokeWidth={2} />
                      </span>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        Animations fluides
                      </span>
                    </div>
                    <IOSSwitch checked={motionEnabled} />
                  </button>
                </section>
              </div>

              {/* GROUP 3: Étude & Rappels */}
              <div>
                <h3 className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--subtle)]">
                  Étude & organisation
                </h3>
                <section className="overflow-hidden rounded-[16px] border border-[var(--outline)] bg-[var(--surface)]">
                  {/* Daily Reminder */}
                  <div className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => void handleToggleReminder()}
                      className="flex min-h-[44px] w-full items-center justify-between gap-3 text-left"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--mistake)] text-white dark:text-[#140F11]">
                          <Bell className="h-4 w-4" strokeWidth={2} />
                        </span>
                        <div>
                          <p className="text-[14px] font-medium text-[var(--ink)]">
                            Rappel d’étude
                          </p>
                          <p className="text-[11px] text-[var(--subtle)]">
                            {reminder.enabled
                              ? `Actif à ${reminder.timeHHMM}`
                              : 'Désactivé'}
                          </p>
                        </div>
                      </div>
                      <IOSSwitch checked={reminder.enabled} />
                    </button>
                    {reminder.enabled && (
                      <div className="mt-2 flex items-center justify-between gap-2 pl-10 text-xs">
                        <label htmlFor="mc-reminder-time" className="text-[var(--muted)]">
                          Heure du rappel
                        </label>
                        <input
                          id="mc-reminder-time"
                          type="time"
                          value={reminder.timeHHMM}
                          onChange={(e) => handleReminderTimeChange(e.target.value)}
                          className="rounded-[8px] border border-[var(--outline)] bg-[var(--bg)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]"
                        />
                      </div>
                    )}
                    {reminderNote && (
                      <p className="mt-1 pl-10 text-[11px] text-[var(--subtle)]">{reminderNote}</p>
                    )}
                  </div>

                  {bookmarks.length > 0 && (
                    <>
                      <div className="ml-[56px] border-t border-[var(--outline)]" />
                      <button
                        type="button"
                        onClick={() => setShowBookmarksList((v) => !v)}
                        aria-expanded={showBookmarksList}
                        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--gold)] text-white dark:text-[#140F11]">
                            <Bookmark className="h-4 w-4" strokeWidth={2} />
                          </span>
                          <span className="text-[14px] font-medium text-[var(--ink)]">
                            Favoris enregistrés
                          </span>
                        </div>
                        <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--subtle)] tabular-nums">
                          <span>{bookmarks.length}</span>
                          <ChevronRight
                            className={`h-4 w-4 transition-transform ${
                              showBookmarksList ? 'rotate-90' : 'rtl:rotate-180'
                            }`}
                            strokeWidth={1.8}
                          />
                        </span>
                      </button>

                      {showBookmarksList && (
                        <div className="divide-y divide-[var(--outline)] border-t border-[var(--outline)] bg-[var(--bg)]">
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
                                      setExpandedBookmarkId((prev) =>
                                        prev === bm.id ? null : bm.id
                                      )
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
                                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--subtle)] hover:text-[var(--mistake)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                                  </button>
                                )}
                              </div>
                              {bm.kind === 'question' && expandedBookmarkId === bm.id && (() => {
                                const foundQ = questions.find((q) => q.id === bm.questionId);
                                return (
                                  <div className="mt-2 space-y-1.5 rounded-[12px] bg-[var(--surface)] p-2.5 text-xs">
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
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {hasCustomOrder && onResetAllOrders && (
                    <>
                      <div className="ml-[56px] border-t border-[var(--outline)]" />
                      <button
                        type="button"
                        onClick={onResetAllOrders}
                        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--subtle)] text-white dark:text-[#140F11]">
                            <ArrowUpDown className="h-4 w-4" strokeWidth={2} />
                          </span>
                          <span className="text-[14px] font-medium text-[var(--ink)]">
                            Ordre des modules
                          </span>
                        </div>
                        <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--profil)]">
                          <span>Réinitialiser</span>
                          <ChevronRight className="h-4 w-4 rtl:rotate-180" strokeWidth={1.8} />
                        </span>
                      </button>
                    </>
                  )}
                </section>
              </div>

              {/* GROUP 4: Compte & Données */}
              <div>
                <h3 className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--subtle)]">
                  Compte & données
                </h3>
                <section className="overflow-hidden rounded-[16px] border border-[var(--outline)] bg-[var(--surface)]">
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
                        className="flex min-h-[52px] w-full items-center justify-between gap-3 bg-[var(--gold-soft)]/45 px-4 py-2.5 text-left transition hover:bg-[var(--gold-soft)]"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--gold)] text-white dark:text-[#140F11]">
                            {pwa.isInstallable ? (
                              <InstallMotionIcon size={16} status="idle" />
                            ) : (
                              <Smartphone className="h-4 w-4" strokeWidth={2} />
                            )}
                          </span>
                          <span className="text-[14px] font-semibold text-[var(--gold-ink)]">
                            {pwa.isInstallable
                              ? 'Installer l’application'
                              : 'Guide d’installation iPhone'}
                          </span>
                        </div>
                        <ChevronRight className="h-4 w-4 text-[var(--gold-ink)] rtl:rotate-180" strokeWidth={1.8} />
                      </button>
                      <div className="ml-[56px] border-t border-[var(--outline)]" />
                    </>
                  )}

                  {onUpdateProfile && (
                    <>
                      <button
                        type="button"
                        onClick={openProfileSubView}
                        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--profil)] text-white dark:text-[#140F11]">
                            <UserCheck className="h-4 w-4" strokeWidth={2} />
                          </span>
                          <span className="text-[14px] font-medium text-[var(--ink)]">
                            Modifier le profil
                          </span>
                        </div>
                        <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" strokeWidth={1.8} />
                      </button>
                      <div className="ml-[56px] border-t border-[var(--outline)]" />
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
                        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--exercices)] text-white dark:text-[#140F11]">
                            <HelpCircle className="h-4 w-4" strokeWidth={2} />
                          </span>
                          <span className="text-[14px] font-medium text-[var(--ink)]">
                            Guide de l’application
                          </span>
                        </div>
                        <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" strokeWidth={1.8} />
                      </button>
                      <div className="ml-[56px] border-t border-[var(--outline)]" />
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onSync();
                      onClose();
                    }}
                    disabled={syncing}
                    className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)] disabled:opacity-60"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--success)] text-white dark:text-[#140F11]">
                        <SyncMotionIcon
                          size={15}
                          syncing={syncing}
                          confirmed={syncConfirmed && isOnline && !hasPendingSync}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium text-[var(--ink)]">
                          {syncing
                            ? 'Synchronisation…'
                            : !isOnline
                            ? pendingSyncCount > 0
                              ? `Hors ligne · ${pendingSyncCount} en file`
                              : 'Hors ligne'
                            : pendingSyncCount > 0
                            ? `${pendingSyncCount} en attente`
                            : hasPendingSync
                            ? 'Non synchronisé'
                            : lastSyncAt
                            ? 'Synchroniser'
                            : 'Synchroniser les données'}
                        </p>
                        <p className="truncate font-mono-num text-[11px] text-[var(--subtle)] tabular-nums">
                          {pendingSyncError
                            ? pendingSyncError
                            : lastSyncFormatted
                            ? `Sync : ${lastSyncFormatted}`
                            : 'Pas encore synchronisé'}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--subtle)] rtl:rotate-180" strokeWidth={1.8} />
                  </button>

                  {onExportMyData && (
                    <>
                      <div className="ml-[56px] border-t border-[var(--outline)]" />
                      <button
                        type="button"
                        onClick={onExportMyData}
                        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--polycop)] text-white dark:text-[#140F11]">
                            <Download className="h-4 w-4" strokeWidth={2} />
                          </span>
                          <span className="text-[14px] font-medium text-[var(--ink)]">
                            Exporter mes données (.json)
                          </span>
                        </div>
                        <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" strokeWidth={1.8} />
                      </button>
                    </>
                  )}

                  <div className="ml-[56px] border-t border-[var(--outline)]" />

                  <button
                    type="button"
                    onClick={() => setShowPrivacy((v) => !v)}
                    aria-expanded={showPrivacy}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--surface-warm)]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--subtle)] text-white dark:text-[#140F11]">
                        <Shield className="h-4 w-4" strokeWidth={2} />
                      </span>
                      <span className="text-[14px] font-medium text-[var(--ink)]">
                        Confidentialité
                      </span>
                    </div>
                    <ChevronRight
                      className={`h-4 w-4 text-[var(--subtle)] transition-transform ${
                        showPrivacy ? 'rotate-90' : 'rtl:rotate-180'
                      }`}
                      strokeWidth={1.8}
                    />
                  </button>
                  {showPrivacy && (
                    <div className="space-y-1.5 border-t border-[var(--outline)] bg-[var(--bg)] px-4 py-3 text-[11px] leading-relaxed text-[var(--muted)]">
                      <p>
                        <strong className="font-semibold text-[var(--ink)]">Connexion :</strong>{' '}
                        Google fournit votre nom, e-mail et photo. Aucun mot de passe stocké.
                      </p>
                      <p>
                        <strong className="font-semibold text-[var(--ink)]">Données :</strong>{' '}
                        filière, leçons terminées, résultats QCM et favoris privés.
                      </p>
                      <p>
                        <strong className="font-semibold text-[var(--ink)]">Engagement :</strong>{' '}
                        aucune publicité, aucun suivi tiers. Export et suppression disponibles ci-dessous.
                      </p>
                    </div>
                  )}
                </section>
              </div>

              {/* GROUP 5: Destructive Account Rows (iOS Inset Card) */}
              <section className="overflow-hidden rounded-[16px] border border-[var(--outline)] bg-[var(--surface)]">
                <button
                  type="button"
                  onClick={() => setConfirmSignOut(true)}
                  className="flex min-h-[50px] w-full items-center justify-center gap-2 px-4 py-2.5 text-[14px] font-semibold text-[var(--mistake)] transition hover:bg-[var(--mistake-soft)]/50"
                >
                  <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                  <span>Se déconnecter</span>
                </button>

                {onDeleteAccount && (
                  <>
                    <div className="border-t border-[var(--outline)]" />
                    <button
                      type="button"
                      disabled={deletingAccount}
                      onClick={() => setConfirmDeleteAccount(true)}
                      className="flex min-h-[50px] w-full items-center justify-center gap-2 px-4 py-2.5 text-[14px] font-semibold text-[var(--mistake)] transition hover:bg-[var(--mistake-soft)]/50 disabled:opacity-55"
                    >
                      <Trash2 className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                      <span>{deletingAccount ? 'Suppression…' : 'Supprimer mon compte'}</span>
                    </button>
                  </>
                )}
              </section>

              <p className="hidden text-center text-[11px] text-[var(--subtle)] lg:block">
                Raccourcis : Alt+1 Cours · Alt+2 Exercices · Alt+3 Polycop · 1–5 choix
              </p>

              <p className="pt-0.5 text-center text-[11px] font-medium text-[var(--subtle)]">
                Fermli · Version {APP_VERSION_NAME}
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
