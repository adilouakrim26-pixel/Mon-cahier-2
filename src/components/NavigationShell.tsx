import React, { useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  Download,
  FileText,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import type { NavTab, UserProfile } from '../types';
import { useScrollDirection } from '../hooks/useScrollDirection';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';
import { IOSInstallHint } from './IOSInstallHint';

interface NavigationShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isAdmin: boolean;
  isOnline: boolean;
  syncing: boolean;
  onSync: () => void;
  onOpenSettings: () => void;
  profile: UserProfile | null;
  photoURL?: string | null;
  pwa: {
    isInstallable: boolean;
    isInstalled: boolean;
    isIOS: boolean;
    install: () => Promise<boolean>;
  };
  children: React.ReactNode;
}

export const NavigationShell: React.FC<NavigationShellProps> = ({
  activeTab,
  onSelectTab,
  isAdmin,
  isOnline,
  syncing,
  onSync,
  onOpenSettings,
  profile,
  photoURL,
  pwa,
  children,
}) => {
  const [showIOS, setShowIOS] = useState(false);
  const headerHidden = useScrollDirection(64);
  const keyboardOpen = useKeyboardOpen();
  const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

  // Exact requested order: Cours -> Exercices -> Polycop -> (Admin)
  const navItems: {
    id: NavTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'modules', label: 'Cours', shortLabel: 'Cours', icon: BookOpen },
    { id: 'qcm', label: 'Exercices', shortLabel: 'Exercices', icon: ClipboardCheck },
    { id: 'polycops', label: 'Polycop', shortLabel: 'Polycop', icon: FileText },
    ...(isAdmin
      ? [{ id: 'admin' as NavTab, label: 'Admin', shortLabel: 'Admin', icon: ShieldCheck }]
      : []),
  ];

  const activeIdx = Math.max(
    0,
    navItems.findIndex((item) => item.id === activeTab)
  );

  const handleInstall = () => {
    if (pwa.isInstallable) {
      void pwa.install();
    } else if (pwa.isIOS) {
      setShowIOS(true);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--ink)]">
      {/* Desktop Fixed Start Solid Sidebar (>= 1024px) */}
      <aside className="fixed inset-y-0 start-0 z-40 hidden w-[264px] flex-col border-e border-[var(--outline-soft)] bg-[var(--surface)] shadow-[2px_0_16px_rgba(6,50,38,0.04)] dark:shadow-[2px_0_24px_rgba(0,0,0,0.35)] lg:flex">
        <div className="flex h-full flex-col px-4 py-6">
          <button
            type="button"
            onClick={() => onSelectTab('modules')}
            className="flex items-center gap-3 rounded-2xl px-2 py-1.5 text-start transition hover:bg-[var(--primary-soft)]/50"
          >
            <img
              src="/icon.svg"
              alt="Mon Cahier"
              className="h-10 w-10 shrink-0 rounded-xl border border-[var(--gold)]/35 shadow-sm"
            />
            <span className="font-display text-lg font-bold tracking-tight text-[var(--ink)] whitespace-nowrap">
              Mon Cahier
            </span>
          </button>

          <nav className="mt-8 flex-1 space-y-1.5" aria-label="Navigation principale">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`flex min-h-[48px] w-full items-center gap-3 rounded-2xl px-3.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--primary)] text-[var(--on-primary)] shadow-sm'
                      : 'text-[var(--muted)] hover:bg-[var(--surface-variant)]/75 hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="h-[19px] w-[19px] shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="space-y-2 border-t border-[var(--outline-soft)] pt-4">
            {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
              <button
                type="button"
                onClick={handleInstall}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-[var(--gold)]/50 bg-[var(--gold-soft)] px-3.5 text-sm font-semibold text-[var(--gold-ink)] transition hover:opacity-92 whitespace-nowrap"
              >
                {pwa.isInstallable ? (
                  <Download className="h-[18px] w-[18px] shrink-0" />
                ) : (
                  <Smartphone className="h-[18px] w-[18px] shrink-0" />
                )}
                <span>{pwa.isInstallable ? 'Installer l’app' : 'Installer (iOS)'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)] px-3.5 text-sm font-medium text-[var(--muted)] transition hover:border-[var(--primary)]/40 hover:text-[var(--ink)] disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-[18px] w-[18px] shrink-0 ${
                  syncing ? 'animate-spin text-[var(--primary)]' : ''
                }`}
              />
              <span>{syncing ? 'Synchronisation…' : 'Synchroniser'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="mt-2 flex min-h-[58px] w-full items-center gap-3 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)] px-3 py-2 text-left transition hover:border-[var(--gold)]"
            >
              {photoURL ? (
                <img
                  src={photoURL}
                  alt={profile?.displayName || 'Profil'}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#063226] text-xs font-bold text-[#F2D79A]">
                  {profile?.initials || 'MC'}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[var(--ink)]">
                  {profile?.displayName || 'Profil'}
                </p>
                <p className="truncate text-[11px] text-[var(--subtle)]">Paramètres & compte</p>
              </div>
            </button>
          </div>
        </div>
      </aside>

      {/* Tablet Auto-Hiding Solid Top Bar (640px – 1023px) */}
      <header
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className={`sticky top-0 z-30 hidden border-b border-[var(--outline-soft)] bg-[var(--surface)] shadow-[0_2px_12px_rgba(6,50,38,0.06)] transition-transform duration-250 ease-out sm:block lg:hidden ${
          headerHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
        }`}
      >
        <div className="flex h-16 items-center justify-between gap-6 px-6">
          <button
            type="button"
            onClick={() => onSelectTab('modules')}
            className="font-editorial text-lg font-bold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0"
          >
            Mon Cahier
          </button>

          <nav className="flex items-center gap-5" aria-label="Navigation tablette">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`min-h-[44px] border-b-2 px-1.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[var(--primary)] text-[var(--primary)]'
                      : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Ouvrir les paramètres"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition hover:opacity-90"
          >
            {photoURL ? (
              <img
                src={photoURL}
                alt={profile?.displayName || 'Profil'}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-xl border border-[var(--gold)]/45 object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#063226] text-xs font-bold text-[#F2D79A]">
                {profile?.initials || 'MC'}
              </div>
            )}
          </button>
        </div>
      </header>

      {/* Mobile Safe-Area Shield so battery/clock/signal ALWAYS stay clearly visible */}
      <div
        aria-hidden="true"
        style={{ height: 'env(safe-area-inset-top)' }}
        className="fixed inset-x-0 top-0 z-40 bg-[var(--surface)] sm:hidden"
      />

      {/* Mobile Auto-Hiding Solid Compact Header (< 640px) */}
      <header
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className={`sticky top-0 z-30 border-b border-[var(--outline-soft)] bg-[var(--surface)] shadow-[0_2px_10px_rgba(6,50,38,0.05)] transition-transform duration-250 ease-out sm:hidden ${
          headerHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
        }`}
      >
        <div className="flex h-14 items-center justify-between gap-4 px-4">
          <button
            type="button"
            onClick={() => onSelectTab('modules')}
            className="flex items-center gap-2.5 text-left"
          >
            <img
              src="/icon.svg"
              alt=""
              className="h-7 w-7 shrink-0 rounded-lg border border-[var(--gold)]/40"
            />
            <span className="font-display text-[17px] font-bold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0">
              Mon Cahier
            </span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              aria-label="Synchroniser"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--muted)] transition active:scale-95 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-[18px] w-[18px] ${syncing ? 'animate-spin text-[var(--primary)]' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Ouvrir les paramètres et le profil"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition active:scale-95"
            >
              {photoURL ? (
                <img
                  src={photoURL}
                  alt={profile?.displayName || 'Profil'}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 rounded-lg border border-[var(--gold)]/45 object-cover"
                />
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#063226] text-[11px] font-bold text-[#F2D79A]">
                  {profile?.initials || 'MC'}
                </div>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="lg:ps-[264px]">
          <div className="mx-auto max-w-[1180px] px-4 pt-3 sm:px-6 lg:px-8">
            <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] px-4 py-2.5 text-xs font-semibold text-[var(--warning)]">
              <WifiOff className="h-4 w-4 shrink-0" />
              <span>Mode hors ligne — Tout est chargé depuis votre téléphone.</span>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="lg:ps-[264px]">
        <div className="mx-auto w-full max-w-[1180px] px-4 pt-4 pb-32 sm:px-6 sm:pb-12 lg:px-8 lg:py-7">
          {children}
        </div>
      </main>

      {/* Mobile Floating Frosted Milk-Glass Capsule (hidden automatically when virtual keyboard is open) */}
      {!keyboardOpen && (
        <nav
          aria-label="Navigation mobile"
          style={{
            bottom: 'max(14px, env(safe-area-inset-bottom))',
          }}
          className="frosted-glass-nav fixed inset-x-4 z-40 h-[66px] rounded-[33px] p-1.5 sm:hidden"
        >
          <div className="relative flex h-full w-full items-center">
            {/* Smooth sliding glass pill indicator (RTL & LTR safe) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 start-0 rounded-[27px] bg-[var(--primary-soft)] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] ring-1 ring-[var(--primary)]/15 transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
              style={{
                width: `${100 / navItems.length}%`,
                transform: `translate3d(${isRtl ? -activeIdx * 100 : activeIdx * 100}%, 0, 0)`,
              }}
            />

          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative z-10 flex h-full flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 transition-colors duration-150 ${
                  active
                    ? 'text-[var(--primary)]'
                    : 'text-[var(--subtle)] active:scale-95'
                }`}
              >
                <Icon className="h-[20px] w-[20px]" />
                <span
                  className={`text-[11px] leading-none whitespace-nowrap ${
                    active ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
          </div>
        </nav>
      )}

      {showIOS && <IOSInstallHint onClose={() => setShowIOS(false)} />}
    </div>
  );
};
