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
          <div className="mc-card-hero w-full max-w-md p-8 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-[16px] bg-[var(--mistake-soft)] text-[var(--mistake)]">
              <AlertTriangle className="h-6 w-6" strokeWidth={1.8} />
            </div>
            <h1 className="font-editorial text-2xl font-bold text-[var(--ink)]">
              Erreur d’affichage
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
              Rechargez l’application pour reprendre votre révision en toute sécurité.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mc-btn-primary mt-6 w-full sm:w-auto"
            >
              <RotateCcw className="h-4 w-4" strokeWidth={1.8} />
              <span>Recharger Mon Cahier</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
