import React, { useState } from 'react';
import {
  Download,
  LayoutGrid,
  List,
  LogOut,
  Moon,
  RefreshCw,
  Smartphone,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type { LayoutMode, UserProfile } from '../types';
import { IOSInstallHint } from './IOSInstallHint';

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
  layoutMode: LayoutMode;
  onSetLayoutMode: (mode: LayoutMode) => void;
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
  layoutMode,
  onSetLayoutMode,
  motionEnabled,
  onToggleMotion,
  syncing,
  onSync,
  onSignOut,
  pwa,
}) => {
  const [showIOS, setShowIOS] = useState(false);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-md sm:items-center sm:p-5"
      onClick={onClose}
    >
      <div
        className="liquid-glass mc-sheet-in flex max-h-[90dvh] w-full max-w-[460px] flex-col overflow-hidden rounded-t-[32px] sm:rounded-[32px]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
      >
        {/* Drag handle on mobile */}
        <div className="flex justify-center pt-3 sm:hidden" aria-hidden="true">
          <div className="h-1.5 w-10 rounded-full bg-[var(--outline)]/70" />
        </div>

        {/* Sheet Header */}
        <div className="flex items-center justify-between px-6 pt-4 pb-3">
          <h2 id="settings-modal-title" className="font-display text-lg font-bold text-[var(--ink)]">
            Profil & Préférences
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="flex h-11 w-11 items-center justify-center rounded-2xl text-[var(--muted)] transition hover:bg-[var(--surface-variant)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Grouped Cards */}
        <div className="space-y-4 overflow-y-auto px-6 pb-8">
          {/* Card 1: Profile */}
          <section className="rounded-3xl border border-[var(--outline-soft)] bg-[var(--surface)]/85 p-5">
            <div className="flex items-center gap-4">
              {photoURL ? (
                <img
                  src={photoURL}
                  alt={profile?.displayName || 'Avatar'}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 rounded-2xl border border-[var(--gold)]/50 object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#063226] font-display text-lg font-bold text-[#F2D79A] border border-[#D4AF6A]/45">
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
                  Filière {profile?.track || 'IPS1'} · ISPITS
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--outline-soft)] pt-4">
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

          {/* Card 2: Appearance & UX */}
          <section className="overflow-hidden rounded-3xl border border-[var(--outline-soft)] bg-[var(--surface)]/85">
            <div className="px-5 pt-4 pb-2">
              <h3 className="text-xs font-semibold text-[var(--subtle)]">Apparence & confort</h3>
            </div>

            {/* Dark mode */}
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="flex min-h-[56px] w-full items-center justify-between px-5 py-3 text-left transition hover:bg-[var(--surface-variant)]/55"
            >
              <div className="flex items-center gap-3">
                {darkMode ? (
                  <Moon className="h-5 w-5 text-[var(--gold)]" />
                ) : (
                  <Sun className="h-5 w-5 text-[var(--warning)]" />
                )}
                <div>
                  <p className="text-sm font-semibold text-[var(--ink)]">Mode sombre</p>
                  <p className="text-xs text-[var(--subtle)]">
                    {darkMode ? 'Ardoise forêt activée' : 'Ivoire académique activé'}
                  </p>
                </div>
              </div>
              <span
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  darkMode ? 'bg-[var(--primary)]' : 'bg-[var(--outline)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    darkMode ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            <div className="mx-5 border-t border-[var(--outline-soft)]" />

            {/* Grid / List layout */}
            <div className="flex min-h-[56px] items-center justify-between gap-3 px-5 py-3">
              <div className="flex items-center gap-3">
                {layoutMode === 'grid' ? (
                  <LayoutGrid className="h-5 w-5 text-[var(--primary)]" />
                ) : (
                  <List className="h-5 w-5 text-[var(--primary)]" />
                )}
                <div>
                  <p className="text-sm font-semibold text-[var(--ink)]">Disposition des cartes</p>
                  <p className="text-xs text-[var(--subtle)]">Liste large recommandée</p>
                </div>
              </div>
              <div className="flex rounded-xl bg-[var(--surface-variant)] p-1">
                <button
                  type="button"
                  onClick={() => onSetLayoutMode('list')}
                  className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold transition ${
                    layoutMode === 'list'
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--subtle)] hover:text-[var(--ink)]'
                  }`}
                >
                  Liste
                </button>
                <button
                  type="button"
                  onClick={() => onSetLayoutMode('grid')}
                  className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold transition ${
                    layoutMode === 'grid'
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--subtle)] hover:text-[var(--ink)]'
                  }`}
                >
                  Grille
                </button>
              </div>
            </div>

            <div className="mx-5 border-t border-[var(--outline-soft)]" />

            {/* Motion effects */}
            <button
              type="button"
              onClick={onToggleMotion}
              className="flex min-h-[56px] w-full items-center justify-between px-5 py-3 text-left transition hover:bg-[var(--surface-variant)]/55"
            >
              <div className="flex items-center gap-3">
                <Sparkles className="h-5 w-5 text-[var(--violet)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--ink)]">Effets de mouvement</p>
                  <p className="text-xs text-[var(--subtle)]">
                    {motionEnabled ? 'Animations fluides actives' : 'Animations réduites'}
                  </p>
                </div>
              </div>
              <span
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  motionEnabled ? 'bg-[var(--primary)]' : 'bg-[var(--outline)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    motionEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>
          </section>

          {/* Card 3: Actions */}
          <section className="overflow-hidden rounded-3xl border border-[var(--outline-soft)] bg-[var(--surface)]/85">
            <div className="px-5 pt-4 pb-2">
              <h3 className="text-xs font-semibold text-[var(--subtle)]">Actions</h3>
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
                  className="flex min-h-[54px] w-full items-center gap-3 px-5 py-3 text-left text-sm font-semibold text-[var(--gold-ink)] bg-[var(--gold-soft)]/55 transition hover:bg-[var(--gold-soft)]"
                >
                  {pwa.isInstallable ? (
                    <Download className="h-5 w-5 shrink-0" />
                  ) : (
                    <Smartphone className="h-5 w-5 shrink-0" />
                  )}
                  <span>
                    {pwa.isInstallable
                      ? 'Installer l’application (PWA)'
                      : 'Guide d’installation iPhone / iPad'}
                  </span>
                </button>
                <div className="mx-5 border-t border-[var(--outline-soft)]" />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                onSync();
                onClose();
              }}
              disabled={syncing}
              className="flex min-h-[54px] w-full items-center gap-3 px-5 py-3 text-left text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-variant)]/55 disabled:opacity-60"
            >
              <RefreshCw className={`h-5 w-5 shrink-0 text-[var(--primary)] ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Synchronisation…' : 'Forcer la synchronisation'}</span>
            </button>

            <div className="mx-5 border-t border-[var(--outline-soft)]" />

            <button
              type="button"
              onClick={() => {
                onClose();
                onSignOut();
              }}
              className="flex min-h-[54px] w-full items-center gap-3 px-5 py-3 text-left text-sm font-semibold text-[var(--danger)] transition hover:bg-[var(--danger-soft)]/60"
            >
              <LogOut className="h-5 w-5 shrink-0" />
              <span>Se déconnecter</span>
            </button>
          </section>
        </div>
      </div>

      {showIOS && <IOSInstallHint onClose={() => setShowIOS(false)} />}
    </div>
  );
};
