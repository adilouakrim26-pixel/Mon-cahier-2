import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  FileText,
  Heart,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  WifiOff,
  Zap,
} from 'lucide-react';
import { IOSInstallHint } from './IOSInstallHint';
import { TriSpinLoader } from './MicroMotions';

interface AuthGateProps {
  onSignIn: () => Promise<void>;
  loading: boolean;
  error: string | null;
  isOnline: boolean;
  pwa: {
    isInstallable: boolean;
    isInstalled: boolean;
    isIOS: boolean;
    install: () => Promise<boolean>;
  };
}

export const AuthGate: React.FC<AuthGateProps> = ({
  onSignIn,
  loading,
  error,
  isOnline,
  pwa,
}) => {
  const [showIOS, setShowIOS] = useState(false);

  const featureTiles = [
    {
      icon: BookOpen,
      title: 'Cours organisés',
      desc: 'Fiches & PDF hors ligne',
    },
    {
      icon: ClipboardCheck,
      title: 'Exercices',
      desc: 'Séries QCU / QCM',
    },
    {
      icon: FileText,
      title: 'Polycopié (PDF)',
      desc: 'A4 prêt à imprimer',
    },
    {
      icon: TrendingUp,
      title: 'Suivi clair',
      desc: 'Notes & progression',
    },
  ];

  return (
    <div
      data-section="cours"
      style={{
        paddingTop: 'max(18px, env(safe-area-inset-top))',
        paddingBottom: 'max(20px, env(safe-area-inset-bottom))',
        background:
          'radial-gradient(circle at 72% 28%, rgba(74, 222, 128, 0.22) 0%, rgba(16, 86, 48, 0.42) 38%, rgba(6, 27, 16, 1) 82%)',
      }}
      className="relative flex min-h-dvh w-full flex-col justify-between overflow-x-hidden bg-[#061B10] px-5 text-[#ECFDF3] sm:px-8"
    >
      {/* Subtle architectural botanical glow rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 end-0 h-[420px] w-[420px] rounded-full bg-[#4ADE80]/12 blur-[110px]"
      />

      {/* Top Brand Header */}
      <header className="relative z-10 mx-auto flex w-full max-w-[1040px] items-center justify-between pt-1 pb-4">
        <div className="flex items-center gap-3">
          {/* Open book + graduation cap vector emblem inspired by the reference */}
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border border-[#6EE7B7]/30 bg-[#0D3320]/90 text-[#5BE394] shadow-sm">
            <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none" aria-hidden="true">
              <path
                d="M18 4L6 9.5L18 15L30 9.5L18 4Z"
                fill="currentColor"
                fillOpacity="0.92"
              />
              <path
                d="M11 12.2V16.5C11 18.2 14.1 19.8 18 19.8C21.9 19.8 25 18.2 25 16.5V12.2"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                d="M6.5 18.5C9.5 17.6 13.8 18.5 18 21.5C22.2 18.5 26.5 17.6 29.5 18.5V30.5C26 29.4 22 30 18 32.5C14 30 10 29.4 6.5 30.5V18.5Z"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinejoin="round"
              />
              <path d="M18 21.5V32.5" stroke="currentColor" strokeWidth="1.7" />
            </svg>
          </div>
          <div>
            <span className="block font-editorial text-[20px] font-bold leading-none text-white">
              Mon Cahier
            </span>
            <span className="mt-1 block text-[11px] font-medium tracking-wide text-[#A1C4B0]">
              Apprendre · Réviser · Réussir
            </span>
          </div>
        </div>

        <span className="hidden text-xs font-semibold text-[#6EE7B7] sm:inline">
          IPS1 · UM6SS
        </span>
      </header>

      {/* Main Content Split: Hero Showcase + Frosted Sign-In Card */}
      <main className="relative z-10 mx-auto my-auto flex w-full max-w-[1040px] flex-1 flex-col justify-center gap-7 py-4 lg:grid lg:grid-cols-[1.14fr_0.86fr] lg:items-center lg:gap-10">
        {/* Left Hero Zone */}
        <section className="auth-reveal-1 flex flex-col justify-center">
          <div className="auth-reveal-2">
            <h1 className="font-editorial text-[42px] font-bold leading-[1.06] tracking-tight text-white sm:text-[54px]">
              Mon{' '}
              <span className="relative inline-block text-[#5BE394]">
                Cahier
                <svg
                  viewBox="0 0 180 14"
                  className="pointer-events-none absolute -bottom-1.5 start-0 w-full text-[#5BE394]"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M3 10C48 3 128 2.5 177 8.5"
                    stroke="currentColor"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h1>

            <p className="mt-4 text-[18px] font-semibold leading-snug text-white/95 text-balance sm:text-[22px]">
              Une plateforme complète pour réussir en{' '}
              <span className="text-[#5BE394]">Formation Infirmière</span>
            </p>

            <p className="mt-3 max-w-lg text-[14px] leading-relaxed text-[#B4D4C1] sm:text-[15px]">
              Cours, résumés, exercices et plus encore… Tout ce dont vous avez besoin, au même endroit.
            </p>
          </div>

          {/* 2x2 Frosted Glass Feature Tiles */}
          <div className="auth-reveal-3 mt-6 grid grid-cols-2 gap-2.5 sm:gap-3">
            {featureTiles.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-center gap-3 rounded-[16px] border border-[#6EE7B7]/20 bg-white/[0.06] p-3 backdrop-blur-md"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-[#5BE394]/18 text-[#5BE394]">
                    <Icon className="h-5 w-5" strokeWidth={1.9} />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-bold text-white">{item.title}</p>
                    <p className="truncate text-[11px] text-[#A1C4B0]">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Sign-In Frosted Glass Card */}
        <section className="auth-reveal-4 rounded-[26px] border border-[#6EE7B7]/25 bg-[#0B2A1A]/88 p-6 shadow-[0_24px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl sm:p-8">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-editorial text-[24px] font-bold text-white">
                Connexion étudiant
              </h2>
              <p className="mt-1 text-[13.5px] leading-relaxed text-[#A1C4B0]">
                Accédez à vos cours, QCU/QCM et polycopiés synchronisés avec votre compte Google.
              </p>
            </div>
          </div>

          {!isOnline && (
            <div className="mt-4 flex items-center gap-2.5 rounded-[14px] border border-amber-400/35 bg-amber-500/15 px-3.5 py-2.5 text-xs font-medium text-amber-200">
              <WifiOff className="h-4 w-4 shrink-0" strokeWidth={1.8} />
              <span>Internet requis pour la première connexion.</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-[14px] border border-rose-400/35 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-200 sm:text-sm"
            >
              {error}
            </div>
          )}

          {/* Luminous Mint Pill Primary CTA matching the reference button */}
          <button
            type="button"
            onClick={onSignIn}
            disabled={loading}
            className="mt-6 flex min-h-[54px] w-full items-center justify-between gap-3 rounded-full bg-[#5BE394] px-4 py-2 text-[15px] font-bold text-[#061B10] shadow-[0_10px_28px_rgba(91,227,148,0.28)] transition hover:bg-[#6EE7B7] active:scale-[0.98] disabled:opacity-60"
          >
            <span className="flex items-center gap-2.5 ps-1">
              {loading ? (
                <TriSpinLoader size={20} className="text-[#061B10]" />
              ) : (
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white shadow-xs">
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                </span>
              )}
              <span>{loading ? 'Connexion en cours…' : 'Continuer avec Google'}</span>
            </span>

            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#061B10] text-[#5BE394]">
              <ArrowRight className="h-4 w-4 rtl:rotate-180" strokeWidth={2.2} />
            </span>
          </button>

          {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
            <button
              type="button"
              onClick={() => (pwa.isInstallable ? void pwa.install() : setShowIOS(true))}
              className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#6EE7B7]/25 bg-white/[0.06] px-4 text-xs font-semibold text-[#ECFDF3] transition hover:bg-white/[0.10] sm:text-sm"
            >
              <Smartphone className="h-4 w-4 text-[#5BE394]" strokeWidth={1.8} />
              <span>
                {pwa.isInstallable ? 'Installer l’application' : 'Installer sur iPhone / iPad'}
              </span>
            </button>
          )}

          <p className="mt-5 border-t border-white/10 pt-4 text-center text-[11.5px] text-[#A1C4B0]">
            Connexion sécurisée via Google · Étudiants UM6SS
          </p>
        </section>
      </main>

      {/* Bottom Trust Footer Strip inspired by the reference */}
      <footer className="relative z-10 mx-auto mt-3 w-full max-w-[1040px]">
        <div className="grid grid-cols-2 gap-2 rounded-[18px] border border-[#6EE7B7]/18 bg-white/[0.04] px-4 py-3 text-[11.5px] text-[#C5DFD0] backdrop-blur-md sm:grid-cols-4 sm:gap-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#5BE394]" strokeWidth={1.9} />
            <span>Accès rapide et sécurisé</span>
          </div>
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 shrink-0 text-[#FACC15]" strokeWidth={1.9} />
            <span>Interface moderne</span>
          </div>
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 shrink-0 text-[#5BE394]" strokeWidth={1.9} />
            <span>Mobile & ordinateur</span>
          </div>
          <div className="flex items-center gap-2">
            <Heart className="h-4 w-4 shrink-0 text-[#5BE394]" strokeWidth={1.9} />
            <span>Conçu pour réussir</span>
          </div>
        </div>
      </footer>

      {showIOS && <IOSInstallHint onClose={() => setShowIOS(false)} />}
    </div>
  );
};
