import React, { useState } from 'react';
import { BookOpen, CheckCircle2, ShieldCheck, Smartphone, WifiOff } from 'lucide-react';
import { IOSInstallHint } from './IOSInstallHint';
import { InstallMotionIcon, TriSpinLoader } from './MicroMotions';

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
      data-section="cours"
      style={{
        paddingTop: 'max(16px, env(safe-area-inset-top))',
        paddingBottom: 'max(20px, env(safe-area-inset-bottom))',
      }}
      className="relative flex min-h-dvh w-full flex-col bg-[var(--bg)] px-4 sm:items-center sm:justify-center sm:px-6"
    >
      {/* Main layout: calm notebook intro + pinned sign-in card */}
      <div className="relative z-10 flex w-full max-w-[900px] flex-1 flex-col justify-between gap-6 sm:flex-initial lg:grid lg:grid-cols-[1.12fr_0.88fr] lg:items-stretch lg:gap-8">
        {/* Notebook Introduction Panel (single subtle vertical margin ribbon) */}
        <section className="auth-reveal-1 flex flex-col justify-between border-s-[3px] border-s-[var(--cours)] ps-5 py-2 sm:ps-7 sm:py-4 lg:py-6">
          <div>
            <div className="flex items-center gap-3.5">
              <img
                src="/icon.svg"
                alt="Logo Mon Cahier"
                className="h-12 w-12 shrink-0 rounded-[14px] border border-[var(--outline)] bg-[var(--surface-warm)]"
              />
              <div>
                <h1 className="font-editorial text-[26px] font-bold leading-none text-[var(--ink)]">
                  Mon Cahier
                </h1>
                <p className="mt-1 font-mono-num text-[11.5px] font-medium tracking-wide text-[var(--cours)]">
                  IPS1 · UM6SS
                </p>
              </div>
            </div>

            <div className="auth-reveal-2 mt-7 sm:mt-9">
              <h2 className="font-editorial text-[28px] font-bold leading-[1.2] text-[var(--ink)] text-balance sm:text-[34px]">
                Votre espace d’étude, calme et hors ligne.
              </h2>
              <p className="mt-3 max-w-md text-[14.5px] leading-relaxed text-[var(--muted)] sm:text-[15px]">
                Cours, résumés, séries QCU/QCM et polycops prêts à imprimer — organisés comme un
                cahier clair, accessibles même sans connexion.
              </p>
            </div>
          </div>

          <div className="auth-reveal-3 mt-7 space-y-2.5 border-t border-[var(--outline)] pt-5 text-[13.5px] text-[var(--ink)] sm:mt-9 sm:pt-6">
            <div className="flex items-center gap-2.5">
              <BookOpen className="h-4 w-4 shrink-0 text-[var(--cours)]" strokeWidth={1.8} />
              <span>Cours et résumés lisibles hors ligne</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--exercices)]" strokeWidth={1.8} />
              <span>Corrections FR & astuces en arabe (RTL)</span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--polycop)]" strokeWidth={1.8} />
              <span>Progression et polycops A4 prêts à imprimer</span>
            </div>
          </div>
        </section>

        {/* Sign-In Card — single calm hero paper card */}
        <section className="mc-card-hero auth-reveal-4 mt-auto flex flex-col justify-center p-6 sm:mt-0 sm:p-8 lg:justify-between lg:p-9">
          <div>
            <h3 className="font-editorial text-[22px] font-bold text-[var(--ink)]">
              Connexion étudiant
            </h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--muted)]">
              Connectez-vous avec votre compte Google pour retrouver vos cours et votre progression.
            </p>

            {!isOnline && (
              <div className="mt-4 flex items-center gap-2.5 rounded-[14px] border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warning)]">
                <WifiOff className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                <span>Internet requis pour la première connexion.</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-[14px] border border-[var(--mistake)]/35 bg-[var(--mistake-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--mistake)] sm:text-sm"
              >
                {error}
              </div>
            )}

            {/* Single clear thumb-friendly Google Sign-In button */}
            <button
              type="button"
              onClick={onSignIn}
              disabled={loading}
              className="mc-press mt-6 flex min-h-[52px] w-full items-center justify-center gap-3 rounded-[14px] border border-[var(--outline)] bg-[var(--surface)] px-5 py-3 text-[15px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--cours)] hover:bg-[var(--surface-variant)]/50 disabled:opacity-55"
            >
              {loading ? (
                <TriSpinLoader size={20} className="text-[var(--cours)]" />
              ) : (
                <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
              )}
              <span>{loading ? 'Connexion en cours…' : 'Continuer avec Google'}</span>
            </button>
          </div>

          <div className="mt-5 border-t border-[var(--outline)] pt-4 lg:mt-8">
            {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
              <button
                type="button"
                onClick={() => (pwa.isInstallable ? void pwa.install() : setShowIOS(true))}
                className="mc-btn-secondary mb-3 w-full text-xs text-[var(--cours)] sm:text-sm"
              >
                {pwa.isInstallable ? (
                  <InstallMotionIcon size={16} status="idle" />
                ) : (
                  <Smartphone className="h-4 w-4" strokeWidth={1.8} />
                )}
                <span>
                  {pwa.isInstallable ? 'Installer l’application' : 'Installer sur iPhone / iPad'}
                </span>
              </button>
            )}
            <p className="text-center text-[11.5px] text-[var(--muted)]">
              Connexion sécurisée via Google · Étudiants UM6SS
            </p>
          </div>
        </section>
      </div>

      {showIOS && <IOSInstallHint onClose={() => setShowIOS(false)} />}
    </div>
  );
};
