import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { CourseModule } from '../types';

interface RenameDialogProps {
  open: boolean;
  title: string;
  label: string;
  initialValue: string;
  busy?: boolean;
  onCancel: () => void;
  onSave: (nextTitle: string) => void;
}

export const RenameDialog: React.FC<RenameDialogProps> = ({
  open,
  title,
  label,
  initialValue,
  busy = false,
  onCancel,
  onSave,
}) => {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center p-4" role="presentation">
      <div
        className="absolute inset-0 bg-black/45"
        onClick={() => !busy && onCancel()}
        aria-hidden="true"
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim() && !busy) onSave(value.trim());
        }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="elevation-3 relative z-10 w-full max-w-[420px] rounded-[24px] bg-[var(--surface)] p-6 text-[var(--ink)] dark:bg-[#192923]"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-[var(--ink)]">{title}</h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Fermer"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-variant)] text-[var(--muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="mt-4 block text-xs font-semibold text-[var(--subtle)]">
          {label}
          <input
            type="text"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={220}
            className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-3.5 text-sm font-semibold text-[var(--ink)] outline-none focus:border-[var(--primary)]"
          />
        </label>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="inline-flex min-h-[46px] items-center justify-center rounded-xl border border-[var(--outline)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--ink)]"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={busy || !value.trim()}
            className="inline-flex min-h-[46px] items-center justify-center rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)] disabled:opacity-50"
          >
            {busy ? 'Enregistrement…' : 'Enregistrer le titre'}
          </button>
        </div>
      </form>
    </div>
  );
};

interface MoveModuleDialogProps {
  open: boolean;
  lessonTitle: string;
  currentModuleId: string;
  modules: CourseModule[];
  busy?: boolean;
  onCancel: () => void;
  onSelectModule: (mod: CourseModule) => void;
}

export const MoveModuleDialog: React.FC<MoveModuleDialogProps> = ({
  open,
  lessonTitle,
  currentModuleId,
  modules,
  busy = false,
  onCancel,
  onSelectModule,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center p-4" role="presentation">
      <div
        className="absolute inset-0 bg-black/45"
        onClick={() => !busy && onCancel()}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Déplacer vers un autre module"
        className="elevation-3 relative z-10 w-full max-w-[420px] rounded-[24px] bg-[var(--surface)] p-6 text-[var(--ink)] dark:bg-[#192923]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              Déplacer la leçon
            </h2>
            <p className="mt-0.5 text-xs text-[var(--subtle)]">
              Choisissez le module pour « {lessonTitle} »
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Fermer"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-variant)] text-[var(--muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 max-h-[55dvh] space-y-1.5 overflow-y-auto pr-1">
          {modules.map((mod) => {
            const isCurrent = mod.id === currentModuleId;
            return (
              <button
                key={mod.id}
                type="button"
                disabled={busy || isCurrent}
                onClick={() => onSelectModule(mod)}
                className={`flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-start text-sm font-semibold transition ${
                  isCurrent
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                    : 'border-[var(--outline-soft)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--primary)]'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">
                  {mod.code ? `${mod.code} — ` : ''}
                  {mod.shortTitle || mod.title}
                </span>
                {isCurrent && <span className="text-[11px] font-bold">Actuel</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
