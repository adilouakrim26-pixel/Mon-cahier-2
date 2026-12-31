import React from 'react';
import { RotateCcw, AlertTriangle } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Une erreur inattendue est survenue.',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-[var(--bg)] p-6">
          <div className="mc-card w-full max-w-md rounded-3xl p-8 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--danger-soft)] text-[var(--danger)]">
              <AlertTriangle className="h-7 w-7" />
            </div>
            <h1 className="font-display text-xl font-bold text-[var(--ink)]">
              Erreur d’affichage
            </h1>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Rechargez l’application pour reprendre votre révision en toute sécurité.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-6 py-3 text-sm font-semibold text-[var(--on-primary)] transition hover:opacity-92"
            >
              <RotateCcw className="h-4 w-4" />
              Recharger Mon Cahier
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
