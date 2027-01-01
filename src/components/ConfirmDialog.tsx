import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export type ConfirmIntent = 'destructive' | 'primary' | 'choice';

export interface ConfirmDialogProps {
  open: boolean;
  /** Verb + noun title, e.g. "Supprimer la leçon ?" or "تمسح الدرس؟" */
  title: string;
  /** Exact object name highlighted in quotes inside the consequence message */
  subject?: string;
  /** Consequence message (displayed directly, or after quoted subject if provided) */
  consequence?: string;
  /** Optional rich description overriding subject + consequence */
  description?: React.ReactNode;
  /** Safe/left-in-LTR button label. Defaults to "Annuler" (LTR) or "إلغاء" (RTL). */
  safeLabel?: string;
  /** Confirm button label repeating verb + noun (never "Oui"/"Non"/"Confirmer") */
  confirmLabel: string;
  /** Visual/semantic type: destructive (red), primary (brand color), or choice (equal pair) */
  intent: ConfirmIntent;
  /** Reading direction: 'ltr' (French) or 'rtl' (Arabic/Darija) */
  dir?: 'ltr' | 'rtl';
  /** Disable actions while an async operation runs */
  busy?: boolean;
  /** Optional helper action (e.g. jump to first unanswered question) */
  extraAction?: {
    label: string;
    onClick: () => void;
  };
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  subject,
  consequence,
  description,
  safeLabel,
  confirmLabel,
  intent,
  dir = 'ltr',
  busy = false,
  extraAction,
  onCancel,
  onConfirm,
}) => {
  const titleId = useId();
  const descId = useId();
  const safeBtnRef = useRef<HTMLButtonElement | null>(null);

  const isRtl = dir === 'rtl';
  const resolvedSafeLabel = safeLabel ?? (isRtl ? 'إلغاء' : 'Annuler');

  // Lock background scroll & handle Escape key
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    // Move focus to the safe action for keyboard accessibility
    const t = window.setTimeout(() => {
      safeBtnRef.current?.focus();
    }, 30);

    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  const confirmClasses =
    intent === 'destructive'
      ? 'bg-[var(--mistake)] text-white dark:text-[#150E10] hover:opacity-92 focus-visible:ring-[var(--mistake)]/40'
      : intent === 'choice'
      ? 'border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-variant)] focus-visible:ring-[var(--accent)]/35'
      : 'bg-[var(--accent)] text-white dark:text-[#0E1511] hover:opacity-92 focus-visible:ring-[var(--accent)]/40';

  const safeClasses =
    'border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-variant)] focus-visible:ring-[var(--accent)]/30';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-5"
      role="presentation"
    >
      {/* Quiet dark backdrop */}
      <div
        className="absolute inset-0 bg-[#101613]/45 transition-opacity"
        onClick={() => {
          if (!busy) onCancel();
        }}
        aria-hidden="true"
      />

      {/* Clean solid notebook confirmation card */}
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        dir={dir}
        className={`elevation-3 relative z-10 w-full max-w-[420px] rounded-[24px] bg-[var(--surface-warm)] p-6 dark:bg-[var(--surface)] mc-animate-in ${
          isRtl ? 'text-right font-arabic' : 'text-left'
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          <h2
            id={titleId}
            className="text-[19px] font-bold leading-snug tracking-tight text-[var(--ink)]"
          >
            {title}
          </h2>

          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label={isRtl ? 'إغلاق' : 'Fermer'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-variant)] text-[var(--muted)] transition hover:text-[var(--ink)] active:scale-95 disabled:opacity-50"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        <div
          id={descId}
          className="mt-2.5 text-[15px] leading-relaxed text-[var(--muted)]"
        >
          {description ? (
            description
          ) : (
            <p>
              {subject && (
                <>
                  <strong className="font-semibold text-[var(--ink)]">
                    « {subject} »
                  </strong>{' '}
                </>
              )}
              {consequence}
            </p>
          )}
        </div>

        {extraAction && (
          <div className="mt-4">
            <button
              type="button"
              onClick={extraAction.onClick}
              disabled={busy}
              className="flex min-h-[44px] w-full items-center justify-center rounded-[14px] border border-[var(--outline)] bg-[var(--accent-soft)] px-4 text-[13.5px] font-semibold text-[var(--accent)] transition hover:opacity-92 active:scale-[0.98] disabled:opacity-50"
            >
              {extraAction.label}
            </button>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
          <button
            ref={safeBtnRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={`inline-flex min-h-[46px] items-center justify-center rounded-[14px] px-4 text-[14.5px] font-semibold transition active:scale-[0.98] focus:outline-none focus-visible:ring-2 disabled:opacity-50 ${safeClasses}`}
          >
            {resolvedSafeLabel}
          </button>

          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`inline-flex min-h-[46px] items-center justify-center rounded-[14px] px-4 text-[14.5px] font-semibold transition active:scale-[0.98] focus:outline-none focus-visible:ring-2 disabled:opacity-60 ${confirmClasses}`}
          >
            {busy ? (isRtl ? 'جارٍ التنفيذ…' : 'Traitement…') : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
