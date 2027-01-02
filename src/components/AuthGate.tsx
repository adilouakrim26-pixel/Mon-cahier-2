import React, { useState } from 'react';
import { ArrowRight, Smartphone, WifiOff } from 'lucide-react';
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

  return (
    <div
      dir="ltr"
      data-section="cours"
      style={{
        paddingTop: 'max(18px, env(safe-area-inset-top))',
        paddingBottom: 'max(20px, env(safe-area-inset-bottom))',
      }}
      className="relative flex h-dvh w-full flex-col items-center justify-between overflow-hidden bg-[#FAFCFB] px-6 text-[#0B2416]"
    >
      {/* Whisper-soft animated emerald ambient halos on pure white canvas */}
      <div
        aria-hidden="true"
        className="auth-orb-a pointer-events-none absolute -top-28 -right-24 h-[360px] w-[360px] rounded-full bg-[radial-gradient(circle,rgba(21,128,61,0.14)_0%,rgba(74,222,128,0.06)_44%,transparent_72%)] blur-2xl sm:h-[460px] sm:w-[460px]"
      />
      <div
        aria-hidden="true"
        className="auth-orb-b pointer-events-none absolute -bottom-32 -left-24 h-[320px] w-[320px] rounded-full bg-[radial-gradient(circle,rgba(11,77,37,0.10)_0%,rgba(22,163,74,0.04)_48%,transparent_74%)] blur-2xl sm:h-[420px] sm:w-[420px]"
      />

      {/* Ultra-delicate fading hairline grid */}
      <div
        aria-hidden="true"
        style={{
          backgroundImage:
            'linear-gradient(rgba(11, 77, 37, 0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(11, 77, 37, 0.035) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse 72% 65% at 50% 45%, #000 18%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 72% 65% at 50% 45%, #000 18%, transparent 100%)',
        }}
        className="pointer-events-none absolute inset-0"
      />

      {/* Minimal Top Whisper */}
      <header className="auth-reveal-1 relative z-10 flex w-full max-w-[920px] items-center justify-between pt-1">
        <span className="font-editorial text-[18px] font-bold tracking-tight text-[#0B2416]">
          Fermli
        </span>
        <span className="font-condensed text-[11.5px] font-bold tracking-[0.16em] text-[#456452] uppercase">
          Filières paramédicales · UM6SS
        </span>
      </header>

      {/* Single-Screen Zero-Scroll Centered Stage */}
      <main className="relative z-10 flex w-full max-w-[440px] flex-1 flex-col items-center justify-center text-center">
        {/* Large Smoothly-Entering Ornate 'f' App Logo */}
        <div className="auth-logo-enter relative flex h-[142px] w-[142px] items-center justify-center sm:h-[164px] sm:w-[164px]">
          {/* Soft rotating dashed halo */}
          <div
            aria-hidden="true"
            className="auth-orbit-ring pointer-events-none absolute inset-0 rounded-[44px] border border-dashed border-[#15803D]/28 sm:rounded-[50px]"
          />
          {/* Subtle inner glow ring */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[10px] rounded-[36px] bg-[#15803D]/[0.05] sm:rounded-[40px]"
          />
          <div className="auth-emblem-float relative flex h-[112px] w-[112px] items-center justify-center rounded-[33px] bg-gradient-to-br from-[#07361A] via-[#105E2F] to-[#178240] shadow-[0_24px_48px_-14px_rgba(11,77,37,0.42)] ring-1 ring-white/50 sm:h-[128px] sm:w-[128px] sm:rounded-[38px]">
            <svg width="70" height="70" viewBox="0 0 48 48" fill="none" aria-hidden="true" className="sm:h-[80px] sm:w-[80px]">
              <path
                d="M31.5 11.5C30.2 8.8 27.6 7.5 25 8.1C21.3 8.9 19.6 12.6 19.2 17.5L17.4 33.8C16.9 38.4 15.1 40.9 12.4 40.6C10.9 40.4 9.8 39.2 10.1 37.8"
                stroke="#FFFFFF"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mc-f-stroke"
              />
              <path
                d="M12.8 21.8C16.5 20.6 21.8 20.4 26.8 21.4C28.8 21.8 30.2 21.2 31.2 20.1"
                stroke="#D1FAE5"
                strokeWidth="2.8"
                strokeLinecap="round"
                className="mc-f-cross"
              />
              <circle cx="32.2" cy="11.6" r="2.3" fill="#FFFFFF" className="mc-f-dot" />
            </svg>
          </div>
        </div>

        {/* User's Signature Phrase — Elegantly Typeset */}
        <div className="mt-7 sm:mt-8">
          <h1 className="auth-reveal-2 font-editorial text-[29px] font-bold leading-[1.08] tracking-[0.03em] text-[#0B2416] sm:text-[38px]">
            NAJA7 INCHALLAH
          </h1>
          <p className="auth-reveal-3 mt-1.5 font-condensed text-[20px] font-bold tracking-[0.22em] text-[#146B35] uppercase sm:text-[24px]">
            AWDA FRAMLIYA
          </p>
        </div>

        {/* Delicate Animated Emerald Pulse Hairline */}
        <svg
          viewBox="0 0 180 18"
          fill="none"
          className="auth-reveal-3 mt-4 h-[18px] w-[148px] text-[#15803D]"
          aria-hidden="true"
        >
          <path
            d="M2 9H56L64 3L72 15L80 5L86 11L91 9H178"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="auth-pulse-line"
          />
        </svg>

        {/* Alerts only when needed */}
        {!isOnline && (
          <div className="auth-reveal-4 mt-4 flex w-full max-w-[330px] items-center justify-center gap-2 rounded-[14px] border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
            <WifiOff className="h-4 w-4 shrink-0" strokeWidth={1.85} />
            <span>Internet requis pour la connexion.</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="auth-reveal-4 mt-4 w-full max-w-[330px] rounded-[14px] border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800"
          >
            {error}
          </div>
        )}

        {/* Direct Zero-Scroll Google Sign-In Pill */}
        <div className="auth-reveal-4 mt-7 w-full max-w-[330px] sm:mt-8">
          <button
            type="button"
            onClick={onSignIn}
            disabled={loading}
            className="group relative flex min-h-[54px] w-full items-center justify-between gap-3 overflow-hidden rounded-full bg-gradient-to-r from-[#093B1D] via-[#115B2F] to-[#16743B] px-3 py-2 text-[15px] font-semibold text-white shadow-[0_14px_30px_-10px_rgba(11,77,37,0.44)] transition duration-200 hover:shadow-[0_18px_36px_-10px_rgba(11,77,37,0.52)] active:scale-[0.98] disabled:opacity-65"
          >
            <span
              aria-hidden="true"
              className="auth-cta-sheen pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-transparent via-white/30 to-transparent"
            />

            <span className="relative flex items-center gap-3 ps-0.5">
              {loading ? (
                <TriSpinLoader size={20} className="text-white" />
              ) : (
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white shadow-xs">
                  <svg className="h-[17px] w-[17px]" viewBox="0 0 24 24" aria-hidden="true">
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

            <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/16 text-white transition-transform duration-200 group-hover:translate-x-0.5 group-hover:bg-white/24">
              <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
            </span>
          </button>

          {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
            <button
              type="button"
              onClick={() => (pwa.isInstallable ? void pwa.install() : setShowIOS(true))}
              className="mt-3 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold text-[#156936] transition hover:bg-[#15803D]/8 active:scale-[0.97]"
            >
              <Smartphone className="h-3.5 w-3.5" strokeWidth={2} />
              <span>
                {pwa.isInstallable ? 'Installer l’application' : 'Installer sur iPhone / iPad'}
              </span>
            </button>
          )}
        </div>
      </main>

      {/* Quiet Bottom Line */}
      <footer className="auth-reveal-4 relative z-10 w-full max-w-[920px] pb-0.5 text-center">
        <span className="text-[11px] font-medium tracking-wide text-[#5C7566]">
          Accès sécurisé via Google
        </span>
      </footer>

      {showIOS && <IOSInstallHint onClose={() => setShowIOS(false)} />}
    </div>
  );
};
