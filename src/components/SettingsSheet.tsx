import React, { useState } from 'react';
import {
  Download,
  Globe,
  LogOut,
  Moon,
  RefreshCw,
  Smartphone,
  Sparkles,
  Sun,
  Type,
} from 'lucide-react';
import type { UserProfile } from '../types';
import { IOSInstallHint } from './IOSInstallHint';
import { GlassSheet } from './GlassSheet';
import { ConfirmDialog } from './ConfirmDialog';

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  photoURL?: string | null;
  isAdmin: boolean;
  completedCount: number;
  totalLessons: number;
  attemptCount: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  showArabicTips: boolean;
  onToggleArabicTips: () => void;
  largeText: boolean;
  onToggleLargeText: () => void;
  motionEnabled: boolean;
  onToggleMotion: () => void;
  syncing: boolean;
  onSync: () => void;
  onSignOut: () => void;
  pwa: {
    isInstallable: boolean;
    isInstalled: boolean;
    isIOS: boolean;
    install: () => Promise<boolean>;
  };
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  open,
  onClose,
  profile,
  photoURL,
  isAdmin,
  completedCount,
  totalLessons,
  attemptCount,
  darkMode,
  onToggleDarkMode,
  showArabicTips,
  onToggleArabicTips,
  largeText,
  onToggleLargeText,
  motionEnabled,
  onToggleMotion,
  syncing,
  onSync,
  onSignOut,
  pwa,
}) => {
  const [showIOS, setShowIOS] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  return (
    <>
      <GlassSheet
        open={open}
        onClose={onClose}
        title="Profil & Préférences"
        maxWidthClass="max-w-[440px]"
      >
        <div className="space-y-3.5 pb-2">
          {/* Card 1: Profile */}
          <section className="liquid-group rounded-[24px] p-4">
            <div className="flex items-center gap-3.5">
              {photoURL ? (
                <img
                  src={photoURL}
                  alt={profile?.displayName || 'Avatar'}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 shrink-0 rounded-2xl border border-[var(--gold)]/50 object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF6A]/45 bg-[#063226] font-display text-lg font-bold text-[#F2D79A]">
                  {profile?.initials || 'MC'}
                </div>
              )}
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
                </div>
                <p className="truncate text-xs text-[var(--subtle)]">{profile?.email}</p>
                <p className="mt-1 text-xs font-medium text-[var(--primary)]">
                  Filière {profile?.track || 'IPS1'} · UM6SS
                </p>
              </div>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-3 border-t border-[var(--outline-soft)] pt-3.5">
              <div>
                <p className="text-[11px] font-medium text-[var(--subtle)]">Leçons lues</p>
                <p className="mt-0.5 font-mono-num text-base font-semibold text-[var(--ink)] tabular-nums">
                  {completedCount}
                  <span className="text-xs font-normal text-[var(--subtle)]"> / {totalLessons}</span>
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[var(--subtle)]">Tentatives</p>
                <p className="mt-0.5 font-mono-num text-base font-semibold text-[var(--ink)] tabular-nums">
                  {attemptCount}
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
              <span className="shrink-0 rounded-lg bg-[var(--surface-variant)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]">
                {showArabicTips ? 'FR + AR' : 'FR'}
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
              <span className="shrink-0 rounded-lg bg-[var(--surface-variant)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)]">
                {largeText ? 'Grand' : 'Normal'}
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
                    <Download className="h-[19px] w-[19px] shrink-0" />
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
              <RefreshCw
                className={`h-[19px] w-[19px] shrink-0 text-[var(--primary)] ${
                  syncing ? 'animate-spin' : ''
                }`}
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
