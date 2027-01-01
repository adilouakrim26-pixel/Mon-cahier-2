import React, { useEffect, useState } from 'react';
import {
  ArrowUpDown,
  ChevronRight,
  Globe,
  LogOut,
  Moon,
  Pencil,
  Smartphone,
  Sparkles,
  Sun,
  Type,
  X,
} from 'lucide-react';
import type { UserProfile } from '../types';
import { AVATAR_PRESETS, type AvatarPresetId } from '../lib/avatars';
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
  completedCount: number;
  totalLessons: number;
  attemptCount: number;
  offlineAvailableCount: number;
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
  completedCount,
  totalLessons,
  attemptCount,
  offlineAvailableCount,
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
  pwa,
}) => {
  const [showIOS, setShowIOS] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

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
      return;
    }
    setDraftName(profile?.displayName || '');
    setDraftTrack(profile?.track || 'IPS1');
    setDraftAvatar(avatarId);
  }, [open, profile?.displayName, profile?.track, avatarId]);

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
        <div className="space-y-3.5 pb-2">
          {/* Card 1: Profile + Inline Editor */}
          <section className="liquid-group rounded-[24px] p-4">
            <div className="flex items-center gap-3.5">
              <UserAvatar
                avatarId={editingProfile ? draftAvatar : avatarId}
                photoURL={photoURL}
                displayName={editingProfile ? draftName || profile?.displayName : profile?.displayName}
                initials={profile?.initials}
                sizeClass="h-14 w-14"
                roundedClass="rounded-2xl"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate font-display text-base font-bold text-[var(--ink)]">
                    {profile?.displayName || 'Étudiant'}
                  </p>
                  {isAdmin && (
                    <span className="shrink-0 rounded-md bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gold-ink)]">
                      Admin
                    </span>
                  )}
                  {justSavedProfile && !editingProfile && (
                    <VerifyCheckIcon size={16} done animate />
                  )}
                </div>
                <p className="truncate text-xs text-[var(--subtle)]">{profile?.email}</p>
                <p className="mt-1 text-xs font-medium text-[var(--primary)]">
                  Filière {profile?.track || 'IPS1'} · UM6SS
                </p>
              </div>

              {onUpdateProfile && (
                <button
                  type="button"
                  onClick={() => setEditingProfile((prev) => !prev)}
                  aria-label={editingProfile ? 'Fermer l’édition du profil' : 'Modifier mon profil'}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--outline-soft)] bg-[var(--surface)]/80 text-[var(--primary)] transition hover:border-[var(--primary)]/50 active:scale-95"
                >
                  {editingProfile ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
                </button>
              )}
            </div>

            {/* Inline Profile Editor */}
            {editingProfile && onUpdateProfile && (
              <form
                onSubmit={(e) => void handleSaveProfile(e)}
                className="mt-4 space-y-3 border-t border-[var(--outline-soft)] pt-3.5"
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
                        className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 transition ${
                          draftAvatar === 'auto'
                            ? 'border-[var(--primary)] bg-[var(--primary-soft)]/70 ring-1 ring-[var(--primary)]'
                            : 'border-[var(--outline-soft)] bg-[var(--surface)]/70 hover:border-[var(--outline)]'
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
                          className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 transition ${
                            active
                              ? 'border-[var(--primary)] bg-[var(--primary-soft)]/70 ring-1 ring-[var(--primary)]'
                              : 'border-[var(--outline-soft)] bg-[var(--surface)]/70 hover:border-[var(--outline)]'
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
                    placeholder="Votre prénom et nom"
                    className="min-h-[42px] w-full rounded-xl border border-[var(--outline)] bg-[var(--surface)] px-3 text-sm font-medium text-[var(--ink)] outline-none focus:border-[var(--primary)]"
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
                        className={`min-h-[38px] rounded-xl border text-xs font-bold transition ${
                          draftTrack === opt
                            ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                            : 'border-[var(--outline-soft)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--outline)]'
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
                    className="min-h-[40px] rounded-xl px-3.5 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--ink)]/5"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={savingProfile || !draftName.trim()}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] transition active:scale-95 disabled:opacity-55"
                  >
                    {savingProfile && <TriSpinLoader size={15} />}
                    <span>Enregistrer</span>
                  </button>
                </div>
              </form>
            )}

            <div className="mt-3.5 grid grid-cols-3 gap-2.5 border-t border-[var(--outline-soft)] pt-3.5">
              <div className="flex items-center gap-2">
                <GoalRing
                  size={24}
                  percent={progressPct}
                  className={progressPct >= 100 ? 'text-[var(--success)]' : 'text-[var(--primary)]'}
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
                  {attemptCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[var(--subtle)]">Cours hors ligne</p>
                <p className="mt-0.5 font-mono-num text-sm font-semibold text-[var(--ink)] tabular-nums">
                  {offlineAvailableCount}
                  <span className="text-[11px] font-normal text-[var(--subtle)]">
                    /{totalLessons}
                  </span>
                </p>
              </div>
            </div>
          </section>

          {/* Card 2: Appearance, Language & Reading */}
          <section className="liquid-group overflow-hidden rounded-[24px]">
            <div className="px-4 pt-3.5 pb-1.5">
              <h3 className="text-xs font-semibold text-[var(--subtle)]">
                Apparence & lecture
              </h3>
            </div>

            {/* Dark mode */}
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--ink)]/5"
            >
              <div className="flex items-center gap-3">
                {darkMode ? (
                  <Moon className="h-[19px] w-[19px] text-[var(--gold)]" />
                ) : (
                  <Sun className="h-[19px] w-[19px] text-[var(--warning)]" />
                )}
                <div>
                  <p className="text-sm font-semibold text-[var(--ink)]">Mode sombre</p>
                  <p className="text-xs text-[var(--subtle)]">
                    {darkMode ? 'Ardoise forêt' : 'Ivoire académique'}
                  </p>
                </div>
              </div>
              <span
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-300 ${
                  darkMode ? 'bg-[var(--primary)]' : 'bg-[var(--outline)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-300 ${
                    darkMode ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            <div className="mx-4 border-t border-[var(--outline-soft)]" />

            {/* Language / Arabic explanations */}
            <button
              type="button"
              onClick={onToggleArabicTips}
              className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--ink)]/5"
            >
              <div className="flex items-center gap-3">
                <Globe className="h-[19px] w-[19px] text-[var(--info)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--ink)]">Langue des explications</p>
                  <p className="text-xs text-[var(--subtle)]">
                    {showArabicTips ? 'Français + astuces العربية' : 'Français uniquement'}
                  </p>
                </div>
              </div>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="rounded-lg bg-[var(--surface-variant)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]">
                  {showArabicTips ? 'FR + AR' : 'FR'}
                </span>
                <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" />
              </span>
            </button>

            <div className="mx-4 border-t border-[var(--outline-soft)]" />

            {/* Reading Text Size */}
            <button
              type="button"
              onClick={onToggleLargeText}
              className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--ink)]/5"
            >
              <div className="flex items-center gap-3">
                <Type className="h-[19px] w-[19px] text-[var(--primary)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--ink)]">Taille du texte</p>
                  <p className="text-xs text-[var(--subtle)]">
                    {largeText ? 'Confort + (agrandi)' : 'Standard'}
                  </p>
                </div>
              </div>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="rounded-lg bg-[var(--surface-variant)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]">
                  {largeText ? 'Grand' : 'Normal'}
                </span>
                <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" />
              </span>
            </button>

            <div className="mx-4 border-t border-[var(--outline-soft)]" />

            {/* Motion effects */}
            <button
              type="button"
              onClick={onToggleMotion}
              className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--ink)]/5"
            >
              <div className="flex items-center gap-3">
                <Sparkles className="h-[19px] w-[19px] text-[var(--violet)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--ink)]">Animations fluides</p>
                  <p className="text-xs text-[var(--subtle)]">
                    {motionEnabled ? 'Activées' : 'Réduites'}
                  </p>
                </div>
              </div>
              <span
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-300 ${
                  motionEnabled ? 'bg-[var(--primary)]' : 'bg-[var(--outline)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-300 ${
                    motionEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            {hasCustomOrder && onResetAllOrders && (
              <>
                <div className="mx-4 border-t border-[var(--outline-soft)]" />
                <button
                  type="button"
                  onClick={onResetAllOrders}
                  className="flex min-h-[54px] w-full items-center justify-between px-4 py-2.5 text-left transition hover:bg-[var(--ink)]/5"
                >
                  <div className="flex items-center gap-3">
                    <ArrowUpDown className="h-[19px] w-[19px] text-[var(--primary)]" />
                    <div>
                      <p className="text-sm font-semibold text-[var(--ink)]">
                        Ordre personnalisé
                      </p>
                      <p className="text-xs text-[var(--subtle)]">
                        Rétablir l’ordre par défaut des cours
                      </p>
                    </div>
                  </div>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded-lg bg-[var(--surface-variant)] px-2.5 py-1 text-xs font-semibold text-[var(--primary)]">
                      Réinitialiser
                    </span>
                    <ChevronRight className="h-4 w-4 text-[var(--subtle)] rtl:rotate-180" />
                  </span>
                </button>
              </>
            )}
          </section>

          {/* Card 3: Actions */}
          <section className="liquid-group overflow-hidden rounded-[24px]">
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
                  className="flex min-h-[52px] w-full items-center gap-3 bg-[var(--gold-soft)]/55 px-4 py-2.5 text-left text-sm font-semibold text-[var(--gold-ink)] transition hover:bg-[var(--gold-soft)]"
                >
                  {pwa.isInstallable ? (
                    <InstallMotionIcon size={19} status="idle" />
                  ) : (
                    <Smartphone className="h-[19px] w-[19px] shrink-0" />
                  )}
                  <span>
                    {pwa.isInstallable
                      ? 'Installer l’application (PWA)'
                      : 'Guide d’installation iPhone / iPad'}
                  </span>
                </button>
                <div className="mx-4 border-t border-[var(--outline-soft)]" />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                onSync();
                onClose();
              }}
              disabled={syncing}
              className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--ink)]/5 disabled:opacity-60"
            >
              <SyncMotionIcon
                size={19}
                syncing={syncing}
                confirmed={syncConfirmed}
                className="text-[var(--primary)]"
              />
              <span>{syncing ? 'Synchronisation…' : 'Synchroniser les données'}</span>
            </button>

            <div className="mx-4 border-t border-[var(--outline-soft)]" />

            <button
              type="button"
              onClick={() => setConfirmSignOut(true)}
              className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2.5 text-start text-sm font-semibold text-[var(--danger)] transition hover:bg-[var(--danger-soft)]/60"
            >
              <LogOut className="h-[19px] w-[19px] shrink-0" />
              <span>Se déconnecter</span>
            </button>
          </section>

          <p className="pt-1 text-center text-[11px] font-medium text-[var(--subtle)]">
            Mon Cahier IPS1 · Version 1.0
          </p>
        </div>
      </GlassSheet>

      <ConfirmDialog
        open={confirmSignOut}
        title="Se déconnecter ?"
        description={
          <p>
            Votre session{' '}
            <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
              « {profile?.email || profile?.displayName || 'Mon Cahier'} »
            </strong>{' '}
            sera fermée sur cet appareil. Vos cours resteront enregistrés hors ligne.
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

      {showIOS && <IOSInstallHint onClose={() => setShowIOS(false)} />}
    </>
  );
};
