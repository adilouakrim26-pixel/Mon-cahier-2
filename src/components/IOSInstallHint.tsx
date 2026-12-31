import React from 'react';
import { Share, PlusSquare, X } from 'lucide-react';

interface IOSInstallHintProps {
  onClose: () => void;
}

export const IOSInstallHint: React.FC<IOSInstallHintProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 backdrop-blur-sm sm:items-center"
      onClick={onClose}
    >
      <div
        className="liquid-glass mc-sheet-in w-full max-w-sm rounded-3xl p-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ios-install-title"
      >
        <div className="flex items-start justify-between gap-4">
          <h3 id="ios-install-title" className="font-display text-lg font-bold text-[var(--ink)]">
            Installer sur iPhone / iPad
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--muted)] hover:bg-[var(--surface-variant)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ol className="mt-4 space-y-3 text-sm text-[var(--muted)]">
          <li className="flex items-center gap-3 rounded-2xl bg-[var(--surface-variant)]/70 p-3">
            <Share className="h-5 w-5 shrink-0 text-[var(--primary)]" />
            <span>
              1. Appuyez sur <strong className="text-[var(--ink)]">Partager</strong> dans la barre
              Safari.
            </span>
          </li>
          <li className="flex items-center gap-3 rounded-2xl bg-[var(--surface-variant)]/70 p-3">
            <PlusSquare className="h-5 w-5 shrink-0 text-[var(--primary)]" />
            <span>
              2. Choisissez <strong className="text-[var(--ink)]">Sur l’écran d’accueil</strong>.
            </span>
          </li>
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-[var(--primary)] px-5 py-3 text-sm font-semibold text-[var(--on-primary)] transition hover:opacity-92"
        >
          Compris
        </button>
      </div>
    </div>
  );
};
