import React from 'react';
import { Share, PlusSquare, X } from 'lucide-react';

interface IOSInstallHintProps {
  onClose: () => void;
}

export const IOSInstallHint: React.FC<IOSInstallHintProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#1D2521]/30 p-4 backdrop-blur-[6px] dark:bg-black/62 sm:items-center"
      onClick={onClose}
    >
      <div
        className="liquid-sheet mc-animate-in w-full max-w-sm rounded-[24px] p-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ios-install-title"
      >
        <div className="flex items-start justify-between gap-4">
          <h3 id="ios-install-title" className="font-editorial text-[20px] font-bold text-[var(--ink)]">
            Installer sur iPhone / iPad
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-variant)] text-[var(--ink)] transition hover:opacity-85 active:scale-95"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        <ol className="mt-4 space-y-2.5 text-sm text-[var(--muted)]">
          <li className="flex items-center gap-3 rounded-[14px] border border-[var(--outline)] bg-[var(--surface)] p-3">
            <Share className="h-5 w-5 shrink-0 text-[var(--cours)]" strokeWidth={1.8} />
            <span>
              1. Appuyez sur <strong className="text-[var(--ink)]">Partager</strong> dans la barre
              Safari.
            </span>
          </li>
          <li className="flex items-center gap-3 rounded-[14px] border border-[var(--outline)] bg-[var(--surface)] p-3">
            <PlusSquare className="h-5 w-5 shrink-0 text-[var(--cours)]" strokeWidth={1.8} />
            <span>
              2. Choisissez <strong className="text-[var(--ink)]">Sur l’écran d’accueil</strong>.
            </span>
          </li>
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="mc-btn-primary mt-5 w-full"
        >
          Compris
        </button>
      </div>
    </div>
  );
};
