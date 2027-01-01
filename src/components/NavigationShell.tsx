import React, { useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  FileText,
  ShieldCheck,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import type { NavTab, UserProfile } from '../types';
import type { AvatarPresetId } from '../lib/avatars';
import type { OfflineAvailabilityStats } from '../lib/offlineStatus';
import { useScrollDirection } from '../hooks/useScrollDirection';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';
import { IOSInstallHint } from './IOSInstallHint';
import { UserAvatar } from './UserAvatar';
import { InstallMotionIcon, SyncMotionIcon } from './MicroMotions';

interface NavigationShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isAdmin: boolean;
  isOnline: boolean;
  showDarijaLabels?: boolean;
  offlineStats: OfflineAvailabilityStats;
  syncing: boolean;
  syncConfirmed?: boolean;
  onSync: () => void;
  onOpenSettings: () => void;
  profile: UserProfile | null;
  photoURL?: string | null;
  avatarId?: AvatarPresetId;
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
  showDarijaLabels = false,
  offlineStats,
  syncing,
  syncConfirmed = false,
  onSync,
  onOpenSettings,
  profile,
  photoURL,
  avatarId = 'auto',
  pwa,
  children,
}) => {
  const [showIOS, setShowIOS] = useState(false);
  const headerHidden = useScrollDirection(64);
  const keyboardOpen = useKeyboardOpen();
  const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

  // Exact requested order: Cours -> Exercices -> Polycop -> (Admin)
  const sectionKey =
    activeTab === 'qcm'
      ? 'exercices'
      : activeTab === 'polycops'
      ? 'polycop'
      : activeTab === 'admin'
      ? 'profil'
      : 'cours';

  const navItems: {
    id: NavTab;
    label: string;
    shortLabel: string;
    darijaLabel?: string;
    accentVar: string;
    softVar: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }[] = [
    {
      id: 'modules',
      label: 'Cours',
      shortLabel: 'Cours',
      darijaLabel: 'الدروس',
      accentVar: 'var(--cours)',
      softVar: 'var(--cours-soft)',
      icon: BookOpen,
    },
    {
      id: 'qcm',
      label: 'Exercices',
      shortLabel: 'Exercices',
      darijaLabel: 'التمارين',
      accentVar: 'var(--exercices)',
      softVar: 'var(--exercices-soft)',
      icon: ClipboardCheck,
    },
    {
      id: 'polycops',
      label: 'Polycop',
      shortLabel: 'Polycop',
      darijaLabel: 'الطباعة',
      accentVar: 'var(--polycop)',
      softVar: 'var(--polycop-soft)',
      icon: FileText,
    },
    ...(isAdmin
      ? [
          {
            id: 'admin' as NavTab,
            label: 'Admin',
            shortLabel: 'Admin',
            accentVar: 'var(--profil)',
            softVar: 'var(--profil-soft)',
            icon: ShieldCheck,
          },
        ]
      : []),
  ];

  const activeIdx = Math.max(
    0,
    navItems.findIndex((item) => item.id === activeTab)
  );
  const activeItem = navItems[activeIdx] || navItems[0];

  const handleInstall = () => {
    if (pwa.isInstallable) {
      void pwa.install();
    } else if (pwa.isIOS) {
      setShowIOS(true);
    }
  };

  return (
    <div data-section={sectionKey} className="min-h-dvh bg-[var(--bg)] text-[var(--ink)]">
      {/* Desktop Fixed Start Solid Sidebar (>= 1024px) */}
      <aside className="fixed inset-y-0 start-0 z-40 hidden w-[264px] flex-col border-e border-[var(--outline)] bg-[var(--surface-warm)] lg:flex">
        <div className="flex h-full flex-col px-5 py-6">
          <button
            type="button"
            onClick={() => onSelectTab('modules')}
            className="flex items-center gap-3 rounded-[14px] px-2 py-1.5 text-start transition hover:bg-[var(--surface-variant)]/70"
          >
            <img
              src="/icon.svg"
              alt="Mon Cahier"
              className="h-9 w-9 shrink-0 rounded-[10px] border border-[var(--outline)]"
            />
            <span className="font-editorial text-[19px] font-bold tracking-tight text-[var(--ink)] whitespace-nowrap">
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
                  style={
                    active
                      ? { backgroundColor: item.softVar, color: item.accentVar }
                      : undefined
                  }
                  className={`flex min-h-[48px] w-full items-center gap-3 rounded-[14px] px-3.5 text-sm transition active:scale-[0.98] whitespace-nowrap ${
                    active
                      ? 'font-semibold'
                      : 'font-medium text-[var(--muted)] hover:bg-[var(--surface-variant)]/65 hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="h-[19px] w-[19px] shrink-0" strokeWidth={active ? 2 : 1.8} />
                  <span className="flex flex-col items-start leading-tight">
                    <span>{item.label}</span>
                    {showDarijaLabels && item.darijaLabel && (
                      <span className="font-arabic text-[10px] font-medium opacity-75">
                        {item.darijaLabel}
                      </span>
                    )}
                  </span>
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
                  <InstallMotionIcon size={18} status="idle" />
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
              <SyncMotionIcon size={18} syncing={syncing} confirmed={syncConfirmed} />
              <span>{syncing ? 'Synchronisation…' : 'Synchroniser'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="mt-2 flex min-h-[58px] w-full items-center gap-3 rounded-2xl border border-[var(--outline-soft)] bg-[var(--bg)] px-3 py-2 text-left transition hover:border-[var(--primary)]/50"
            >
              <UserAvatar
                avatarId={avatarId}
                photoURL={photoURL}
                displayName={profile?.displayName}
                initials={profile?.initials}
                sizeClass="h-9 w-9"
                roundedClass="rounded-xl"
              />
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
        className={`sticky top-0 z-30 hidden border-b border-[var(--outline)] bg-[var(--surface-warm)] transition-transform duration-200 ease-out sm:block lg:hidden ${
          headerHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
        }`}
      >
        <div className="flex h-16 items-center justify-between gap-6 px-6">
          <button
            type="button"
            onClick={() => onSelectTab('modules')}
            className="font-editorial text-[19px] font-bold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0"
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
                  style={
                    active
                      ? { borderColor: item.accentVar, color: item.accentVar }
                      : undefined
                  }
                  className={`min-h-[44px] border-b-2 px-1.5 text-sm transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'font-semibold'
                      : 'border-transparent font-medium text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="flex flex-col items-center leading-tight">
                    <span>{item.shortLabel}</span>
                    {showDarijaLabels && item.darijaLabel && (
                      <span className="font-arabic text-[9.5px] font-medium opacity-75">
                        {item.darijaLabel}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              aria-label="Synchroniser"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--outline-soft)] bg-[var(--bg)] px-2.5 text-xs font-semibold text-[var(--muted)] transition hover:text-[var(--ink)] active:scale-95 disabled:opacity-65"
            >
              <SyncMotionIcon size={16} syncing={syncing} confirmed={syncConfirmed} />
              {(syncing || syncConfirmed) && (
                <span className="whitespace-nowrap">
                  {syncing ? 'Synchronisation…' : 'À jour'}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Ouvrir les paramètres"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition hover:opacity-90"
            >
              <UserAvatar
                avatarId={avatarId}
                photoURL={photoURL}
                displayName={profile?.displayName}
                initials={profile?.initials}
                sizeClass="h-9 w-9"
                roundedClass="rounded-xl"
              />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Safe-Area Shield so battery/clock/signal ALWAYS stay clearly visible */}
      <div
        aria-hidden="true"
        style={{ height: 'env(safe-area-inset-top)' }}
        className="fixed inset-x-0 top-0 z-40 bg-[var(--bg)] sm:hidden"
      />

      {/* Mobile Auto-Hiding Solid Compact Header (< 640px) */}
      <header
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className={`sticky top-0 z-30 border-b border-[var(--outline)] bg-[var(--bg)]/95 backdrop-blur-sm transition-transform duration-200 ease-out sm:hidden ${
          headerHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
        }`}
      >
        <div className="flex h-14 items-center justify-between gap-4 px-5">
          <button
            type="button"
            onClick={() => onSelectTab('modules')}
            className="flex items-center gap-2.5 text-left"
          >
            <img
              src="/icon.svg"
              alt=""
              className="h-7 w-7 shrink-0 rounded-lg border border-[var(--outline)]"
            />
            <span className="font-editorial text-[18px] font-bold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0">
              Mon Cahier
            </span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              aria-label={syncing ? 'Synchronisation en cours' : 'Synchroniser'}
              className={`flex h-10 items-center justify-center rounded-xl text-[var(--muted)] transition active:scale-95 disabled:opacity-65 ${
                syncing || syncConfirmed
                  ? 'gap-1.5 border border-[var(--outline-soft)] bg-[var(--bg)] px-2.5 text-xs font-semibold text-[var(--ink)]'
                  : 'w-10'
              }`}
            >
              <SyncMotionIcon size={18} syncing={syncing} confirmed={syncConfirmed} />
              {syncing && <span className="whitespace-nowrap">Synchronisation…</span>}
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Ouvrir les paramètres et le profil"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition active:scale-95"
            >
              <UserAvatar
                avatarId={avatarId}
                photoURL={photoURL}
                displayName={profile?.displayName}
                initials={profile?.initials}
                sizeClass="h-8 w-8"
                roundedClass="rounded-lg"
              />
            </button>
          </div>
        </div>
      </header>

      {/* Offline Status Banner (thin & calm, never alarming) */}
      {!isOnline && (
        <div className="lg:ps-[264px]">
          <div className="mx-auto max-w-[1120px] px-5 pt-3 sm:px-6 lg:px-8">
            {offlineStats.totalCount === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--outline)] bg-[var(--surface-warm)] px-3.5 py-2 text-xs text-[var(--muted)]">
                <div className="flex items-center gap-2">
                  <WifiOff className="h-3.5 w-3.5 shrink-0 text-[var(--subtle)]" strokeWidth={1.8} />
                  <span>Hors ligne · Aucun cours disponible sur cet appareil.</span>
                </div>
                <button
                  type="button"
                  onClick={onSync}
                  disabled={syncing}
                  className="rounded-lg bg-[var(--surface-variant)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] transition hover:opacity-90 disabled:opacity-50"
                >
                  {syncing ? 'Synchronisation…' : 'Synchroniser'}
                </button>
              </div>
            ) : offlineStats.allAvailable ? (
              <div className="flex items-center gap-2 rounded-[14px] border border-[var(--outline)] bg-[var(--surface-warm)] px-3.5 py-1.5 text-[11.5px] font-medium text-[var(--muted)]">
                <WifiOff className="h-3.5 w-3.5 shrink-0 text-[var(--success)]" strokeWidth={1.8} />
                <span className="tabular-nums">
                  Hors ligne · {offlineStats.availableCount} sur {offlineStats.totalCount} cours disponibles sans connexion.
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--outline)] bg-[var(--surface-warm)] px-3.5 py-2 text-xs font-medium text-[var(--ink)]">
                <div className="flex items-center gap-2">
                  <WifiOff className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" strokeWidth={1.8} />
                  <span className="tabular-nums">
                    Hors ligne · {offlineStats.availableCount}/{offlineStats.totalCount} cours prêts ({offlineStats.remainingCount} restants).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onSync}
                  disabled={syncing}
                  className="rounded-lg bg-[var(--surface-variant)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] transition hover:opacity-90 disabled:opacity-50"
                >
                  {syncing ? 'Synchronisation…' : 'Synchroniser'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Content Area (20px mobile side margin per Living Notebook spec) */}
      <main className="lg:ps-[264px]">
        <div className="mx-auto w-full max-w-[1120px] px-5 pt-4 pb-[calc(116px+env(safe-area-inset-bottom))] sm:px-6 sm:pb-14 lg:px-8 lg:py-8 lg:pb-12">
          {children}
        </div>
      </main>

      {/* Mobile Floating Capsule (calm paper tone, section-colored active indicator) */}
      {!keyboardOpen && (
        <nav
          aria-label="Navigation mobile"
          style={{
            bottom: 'max(14px, env(safe-area-inset-bottom))',
          }}
          className="frosted-glass-nav fixed inset-x-5 z-40 h-[66px] rounded-full p-1.5 sm:hidden"
        >
          <div className="relative flex h-full w-full items-center">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 start-0 rounded-full transition-transform duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
              style={{
                width: `${100 / navItems.length}%`,
                backgroundColor: activeItem.softVar,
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
                style={active ? { color: item.accentVar } : undefined}
                className={`relative z-10 flex h-full flex-1 flex-col items-center justify-center rounded-full px-1 transition-colors duration-160 active:scale-[0.97] ${
                  showDarijaLabels ? 'gap-0.5' : 'gap-1'
                } ${
                  active ? '' : 'text-[var(--muted)]'
                }`}
              >
                <Icon
                  className={showDarijaLabels ? 'h-[18px] w-[18px]' : 'h-[20px] w-[20px]'}
                  strokeWidth={active ? 2.1 : 1.8}
                />
                <span
                  className={`text-[11px] leading-none whitespace-nowrap ${
                    active ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {item.shortLabel}
                </span>
                {showDarijaLabels && item.darijaLabel && (
                  <span className="font-arabic text-[9px] leading-none opacity-80 whitespace-nowrap">
                    {item.darijaLabel}
                  </span>
                )}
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
