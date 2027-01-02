import React, { useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  Edit3,
  FileText,
  Moon,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  WifiOff,
} from 'lucide-react';
import type { NavTab, UserProfile } from '../types';
import type { AvatarPresetId } from '../lib/avatars';
import type { OfflineAvailabilityStats } from '../lib/offlineStatus';
import { useScrollDirection } from '../hooks/useScrollDirection';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';
import { useLanguage } from '../hooks/useLanguage';
import { IOSInstallHint } from './IOSInstallHint';
import { UserAvatar } from './UserAvatar';
import { FermiliMark } from './FermiliLogo';
import { ActionPopoverMenu, type PopoverMenuItem } from './ActionPopoverMenu';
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
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenSettings: () => void;
  onOpenEditProfile?: () => void;
  profile: UserProfile | null;
  photoURL?: string | null;
  customPhotoUrl?: string | null;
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
  darkMode,
  onToggleDarkMode,
  onOpenSettings,
  onOpenEditProfile,
  profile,
  photoURL,
  customPhotoUrl,
  avatarId = 'auto',
  pwa,
  children,
}) => {
  const [showIOS, setShowIOS] = useState(false);
  const headerHidden = useScrollDirection(64);
  const keyboardOpen = useKeyboardOpen();
  const { t, isRtl, lang } = useLanguage();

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
      label: t.navCours,
      shortLabel: t.navCours,
      darijaLabel: lang === 'fr' && showDarijaLabels ? 'الدروس' : undefined,
      accentVar: 'var(--cours)',
      softVar: 'var(--cours-soft)',
      icon: BookOpen,
    },
    {
      id: 'qcm',
      label: t.navExercices,
      shortLabel: t.navExercices,
      darijaLabel: lang === 'fr' && showDarijaLabels ? 'التمارين' : undefined,
      accentVar: 'var(--exercices)',
      softVar: 'var(--exercices-soft)',
      icon: ClipboardCheck,
    },
    {
      id: 'polycops',
      label: t.navPolycop,
      shortLabel: t.navPolycop,
      darijaLabel: lang === 'fr' && showDarijaLabels ? 'الطباعة' : undefined,
      accentVar: 'var(--polycop)',
      softVar: 'var(--polycop-soft)',
      icon: FileText,
    },
    ...(isAdmin
      ? [
          {
            id: 'admin' as NavTab,
            label: t.navAdmin,
            shortLabel: t.navAdmin,
            accentVar: 'var(--violet)',
            softVar: 'var(--violet-soft)',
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
    } else {
      onOpenSettings();
    }
  };

  // Essential-only three-dots menu (smooth spring popover)
  const buildHeaderMenuItems = (): PopoverMenuItem[] => {
    const items: PopoverMenuItem[] = [];
    if (!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS)) {
      items.push({
        id: 'install',
        label: pwa.isInstallable ? t.installApp : t.installAppIos,
        icon: Smartphone,
        onSelect: handleInstall,
      });
    }
    items.push({
      id: 'edit-name',
      label: t.editName,
      icon: Edit3,
      onSelect: () => {
        if (onOpenEditProfile) onOpenEditProfile();
        else onOpenSettings();
      },
    });
    items.push({
      id: 'sync',
      label: syncing ? t.syncing : syncConfirmed ? t.synced : t.sync,
      icon: RefreshCw,
      disabled: syncing,
      onSelect: onSync,
    });
    items.push({
      id: 'settings',
      label: t.settings,
      icon: Settings,
      dividerBefore: true,
      onSelect: onOpenSettings,
    });
    return items;
  };

  return (
    <div data-section={sectionKey} className="min-h-dvh bg-[var(--bg)] text-[var(--ink)]">
      {/* Desktop Fixed Start Sidebar (>= 1024px) */}
      <aside className="fixed inset-y-0 start-0 z-40 hidden w-[264px] flex-col border-e border-[var(--outline)] bg-[var(--surface)] lg:flex">
        <div className="mc-header-motif border-b border-[var(--outline-soft)] px-5 py-5">
          <button
            type="button"
            onClick={() => onSelectTab('modules')}
            className="flex items-center gap-3 rounded-[14px] text-start transition active:scale-[0.98]"
          >
            <FermiliMark size={36} variant="badge" />
            <span className="font-editorial text-[22px] font-bold tracking-tight text-[var(--ink)] whitespace-nowrap">
              {t.brandName}
            </span>
          </button>
        </div>

        <div className="flex flex-1 flex-col px-4 py-5">
          <nav className="flex-1 space-y-1.5" aria-label="Navigation principale">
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
                  className={`flex min-h-[48px] w-full items-center gap-3 rounded-[14px] px-3.5 text-sm transition active:scale-[0.97] whitespace-nowrap ${
                    active
                      ? 'font-semibold'
                      : 'font-medium text-[var(--muted)] hover:bg-[var(--surface-variant)]/70 hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="h-[19px] w-[19px] shrink-0" strokeWidth={active ? 2.1 : 1.8} />
                  <span className="flex flex-col items-start leading-tight">
                    <span>{item.label}</span>
                    {item.darijaLabel && (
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
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleDarkMode}
                aria-label={darkMode ? t.lightMode : t.darkMode}
                className="flex min-h-[44px] flex-1 items-center gap-2.5 rounded-[14px] border border-[var(--outline)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-variant)] active:scale-[0.97]"
              >
                {darkMode ? (
                  <Sun className="h-4 w-4 shrink-0 text-[var(--gold)]" strokeWidth={2} />
                ) : (
                  <Moon className="h-4 w-4 shrink-0 text-[var(--violet)]" strokeWidth={2} />
                )}
                <span className="truncate">{darkMode ? t.lightMode : t.darkMode}</span>
              </button>
              <ActionPopoverMenu
                menuId="header_desktop"
                ariaLabel={t.moreActions}
                items={buildHeaderMenuItems()}
                buttonClassName="h-[44px] w-[44px] border border-[var(--outline)] bg-[var(--bg)]"
              />
            </div>

            {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
              <button
                type="button"
                onClick={handleInstall}
                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[14px] border border-[var(--primary)]/30 bg-[var(--primary-soft)] px-3.5 text-xs font-semibold text-[var(--primary)] transition active:scale-[0.97] whitespace-nowrap"
              >
                {pwa.isInstallable ? (
                  <InstallMotionIcon size={16} status="idle" />
                ) : (
                  <Smartphone className="h-4 w-4 shrink-0" />
                )}
                <span>{pwa.isInstallable ? t.installApp : t.installAppIos}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenSettings}
              className="flex min-h-[56px] w-full items-center gap-3 rounded-[16px] border border-[var(--outline)] bg-[var(--bg)] px-3 py-2 text-start transition hover:border-[var(--primary)]/45 active:scale-[0.98]"
            >
              <UserAvatar
                avatarId={avatarId}
                photoURL={photoURL}
                customPhotoUrl={customPhotoUrl}
                displayName={profile?.displayName}
                initials={profile?.initials}
                sizeClass="h-9 w-9"
                roundedClass="rounded-full"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[var(--ink)]">
                  {profile?.displayName || t.defaultStudentName}
                </p>
                <p className="truncate text-[11px] text-[var(--subtle)]">{t.settings}</p>
              </div>
            </button>
          </div>
        </div>
      </aside>

      {/* Tablet Auto-Hiding Top Bar (640px – 1023px) */}
      <header
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className={`mc-header-motif sticky top-0 z-30 hidden border-b border-[var(--outline)] bg-[var(--surface)]/92 backdrop-blur-md transition-transform duration-200 ease-out sm:block lg:hidden ${
          headerHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
        }`}
      >
        <div className="flex h-16 items-center justify-between gap-4 px-5">
          <button
            type="button"
            onClick={() => onSelectTab('modules')}
            className="flex items-center gap-2.5 text-start whitespace-nowrap shrink-0 active:scale-[0.97] transition"
          >
            <FermiliMark size={32} variant="badge" />
            <span className="font-editorial text-[20px] font-bold tracking-tight text-[var(--ink)]">
              {t.brandName}
            </span>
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
                  className={`min-h-[44px] border-b-2 px-1 text-sm transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'font-semibold'
                      : 'border-transparent font-medium text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? t.lightMode : t.darkMode}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] transition active:scale-90"
            >
              {darkMode ? (
                <Sun className="h-[18px] w-[18px] text-[var(--gold)]" strokeWidth={2} />
              ) : (
                <Moon className="h-[18px] w-[18px] text-[var(--violet)]" strokeWidth={2} />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label={t.settings}
              className="flex h-10 w-10 items-center justify-center rounded-full transition active:scale-90"
            >
              <UserAvatar
                avatarId={avatarId}
                photoURL={photoURL}
                customPhotoUrl={customPhotoUrl}
                displayName={profile?.displayName}
                initials={profile?.initials}
                sizeClass="h-9 w-9"
                roundedClass="rounded-full"
              />
            </button>

            <ActionPopoverMenu
              menuId="header_tablet"
              ariaLabel={t.moreActions}
              items={buildHeaderMenuItems()}
              buttonClassName="h-10 w-10 rounded-full"
            />
          </div>
        </div>
      </header>

      {/* Mobile Safe-Area Shield */}
      <div
        aria-hidden="true"
        style={{ height: 'env(safe-area-inset-top)' }}
        className="fixed inset-x-0 top-0 z-40 bg-[var(--surface)] sm:hidden"
      />

      {/* Mobile Compact Header (< 640px) — logo + motif + theme + avatar + smooth ⋮ */}
      <header
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className={`mc-header-motif sticky top-0 z-30 border-b border-[var(--outline)] bg-[var(--surface)]/92 backdrop-blur-md transition-transform duration-200 ease-out sm:hidden ${
          headerHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
        }`}
      >
        <div className="flex h-14 items-center justify-between gap-2 px-4">
          <button
            type="button"
            onClick={() => onSelectTab('modules')}
            className="flex items-center gap-2 text-start active:scale-[0.96] transition whitespace-nowrap shrink-0"
          >
            <FermiliMark size={30} variant="badge" />
            <span className="font-editorial text-[19px] font-bold tracking-tight text-[var(--ink)]">
              {t.brandName}
            </span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            {(syncing || syncConfirmed) && (
              <span className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--primary)]">
                <SyncMotionIcon size={16} syncing={syncing} confirmed={syncConfirmed} />
              </span>
            )}

            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? t.lightMode : t.darkMode}
              className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] transition hover:bg-[var(--surface-variant)] active:scale-90"
            >
              {darkMode ? (
                <Sun className="h-[18px] w-[18px] text-[var(--gold)]" strokeWidth={2} />
              ) : (
                <Moon className="h-[18px] w-[18px] text-[var(--violet)]" strokeWidth={2} />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label={t.settings}
              className="flex h-10 w-10 items-center justify-center rounded-full transition active:scale-90"
            >
              <UserAvatar
                avatarId={avatarId}
                photoURL={photoURL}
                customPhotoUrl={customPhotoUrl}
                displayName={profile?.displayName}
                initials={profile?.initials}
                sizeClass="h-8 w-8"
                roundedClass="rounded-full"
              />
            </button>

            <ActionPopoverMenu
              menuId="header_mobile"
              ariaLabel={t.moreActions}
              items={buildHeaderMenuItems()}
              buttonClassName="h-10 w-10 rounded-full"
            />
          </div>
        </div>
      </header>

      {/* Offline Status Banner (thin & calm) */}
      {!isOnline && (
        <div className="lg:ps-[264px]">
          <div className="mx-auto max-w-[1160px] px-4 pt-3 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--outline)] bg-[var(--surface)] px-3.5 py-2 text-xs text-[var(--muted)]">
              <div className="flex items-center gap-2">
                <WifiOff className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" strokeWidth={1.9} />
                <span className="tabular-nums">
                  {offlineStats.availableCount}/{offlineStats.totalCount} {t.coursesCount(offlineStats.totalCount)}
                </span>
              </div>
              <button
                type="button"
                onClick={onSync}
                disabled={syncing}
                className="rounded-lg bg-[var(--surface-variant)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] transition active:scale-95 disabled:opacity-50"
              >
                {syncing ? t.syncing : t.sync}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="lg:ps-[264px]">
        <div className="mx-auto w-full max-w-[1160px] px-4 pt-4 pb-[calc(108px+env(safe-area-inset-bottom))] sm:px-6 sm:pb-14 lg:px-8 lg:py-7 lg:pb-12">
          {children}
        </div>
      </main>

      {/* Mobile Floating Frosted Capsule */}
      {!keyboardOpen && (
        <nav
          aria-label="Navigation mobile"
          style={{
            bottom: 'max(12px, env(safe-area-inset-bottom))',
          }}
          className="frosted-glass-nav fixed inset-x-4 z-40 h-[62px] rounded-full p-1.5 sm:hidden"
        >
          <div className="relative flex h-full w-full items-center">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 start-0 rounded-full transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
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
                  className={`relative z-10 flex h-full flex-1 flex-col items-center justify-center rounded-full px-1 transition-all duration-180 active:scale-[0.94] ${
                    item.darijaLabel ? 'gap-0.5' : 'gap-1'
                  } ${active ? '' : 'text-[var(--muted)]'}`}
                >
                  <Icon
                    className={item.darijaLabel ? 'h-[17px] w-[17px]' : 'h-[19px] w-[19px]'}
                    strokeWidth={active ? 2.15 : 1.8}
                  />
                  <span
                    className={`text-[10.5px] leading-none whitespace-nowrap ${
                      active ? 'font-bold' : 'font-medium'
                    }`}
                  >
                    {item.shortLabel}
                  </span>
                  {item.darijaLabel && (
                    <span className="font-arabic text-[8.5px] leading-none opacity-80 whitespace-nowrap">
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
