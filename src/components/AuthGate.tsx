import React, { useState } from 'react';
import { BookOpen, CheckCircle2, Download, ShieldCheck, Smartphone, WifiOff } from 'lucide-react';
import { IOSInstallHint } from './IOSInstallHint';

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
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[var(--bg)] px-5 py-10">
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-24 -left-24 h-80 w-80 rounded-full bg-[#0A4A36]/12 blur-3xl dark:bg-[#4CC99B]/10" />
        <div className="absolute -right-24 -bottom-24 h-80 w-80 rounded-full bg-[#D4AF6A]/18 blur-3xl dark:bg-[#D4AF6A]/10" />
      </div>

      <div className="relative z-10 w-full max-w-[920px] mc-animate-in">
        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] items-stretch">
          {/* Left Hero Showcase */}
          <div className="hero-emerald flex flex-col justify-between rounded-[32px] p-8 sm:p-10 shadow-xl">
            <div>
              <div className="flex items-center gap-3.5">
                <img
                  src="/icon.svg"
                  alt="Logo Mon Cahier"
                  className="h-12 w-12 rounded-2xl border border-[#D4AF6A]/35 shadow-md"
                />
                <div>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-[#FFFEFA]">
                    Mon Cahier
                  </h1>
                  <p className="text-xs font-medium tracking-wide text-[#D4AF6A]">
                    IPS1 · ISPITS Maroc
                  </p>
                </div>
              </div>

              <h2 className="mt-8 font-display text-3xl sm:text-[34px] font-bold leading-[1.18] tracking-tight text-[#FFFEFA] text-balance">
                Tout votre programme infirmier, clair et hors ligne.
              </h2>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#E1EFE7]/90">
                Retrouvez vos modules, polycops, résumés structurés, QCM/QCU et examens blancs
                synchronisés en temps réel avec l’application Android Mon Cahier.
              </p>
            </div>

            <div className="mt-8 space-y-3 border-t border-white/12 pt-6 text-sm text-[#E1EFE7]">
              <div className="flex items-center gap-3">
                <BookOpen className="h-4 w-4 shrink-0 text-[#D4AF6A]" />
                <span>Polycops et résumés lisibles sans connexion</span>
              </div>
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#D4AF6A]" />
                <span>Corrections détaillées français & astuces en arabe (RTL)</span>
              </div>
              <div className="flex items-center gap-3">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#D4AF6A]" />
                <span>Progression et notes /20 synchronisées par compte Google</span>
              </div>
            </div>
          </div>

          {/* Right Sign-In Panel */}
          <div className="liquid-glass flex flex-col justify-between rounded-[32px] p-8 sm:p-10">
            <div>
              <h3 className="font-display text-xl font-bold text-[var(--ink)]">
                Connexion étudiant
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                Connectez-vous avec votre compte Google pour accéder aux cours et synchroniser vos
                tentatives entre mobile et ordinateur.
              </p>

              {!isOnline && (
                <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-4 py-3 text-xs font-medium text-[var(--warning)]">
                  <WifiOff className="h-4 w-4 shrink-0" />
                  <span>Connexion internet requise pour la première authentification.</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-2xl border border-[var(--danger)]/35 bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger)]"
                >
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={onSignIn}
                disabled={loading}
                className="mt-7 flex min-h-[54px] w-full items-center justify-center gap-3 rounded-2xl border border-[var(--outline)] bg-[var(--surface)] px-5 py-3.5 text-[15px] font-semibold text-[var(--ink)] shadow-sm transition hover:border-[var(--gold)] hover:shadow-md active:scale-[0.99] disabled:opacity-60"
              >
                {loading ? (
                  <span className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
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

            <div className="mt-8 border-t border-[var(--outline-soft)] pt-5">
              {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
                <button
                  type="button"
                  onClick={() => (pwa.isInstallable ? void pwa.install() : setShowIOS(true))}
                  className="mb-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--gold)]/55 bg-[var(--gold-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--gold-ink)] transition hover:opacity-92"
                >
                  {pwa.isInstallable ? (
                    <Download className="h-4 w-4" />
                  ) : (
                    <Smartphone className="h-4 w-4" />
                  )}
                  <span>
                    {pwa.isInstallable ? 'Installer l’application' : 'Installer sur iPhone / iPad'}
                  </span>
                </button>
              )}
              <p className="text-center text-xs text-[var(--subtle)]">
                Connexion sécurisée via Firebase Authentication. Aucun accès anonyme.
              </p>
            </div>
          </div>
        </div>
      </div>

      {showIOS && <IOSInstallHint onClose={() => setShowIOS(false)} />}
    </div>
  );
};
