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
      ? 'bg-[#C62828] text-white hover:bg-[#AD2020] focus-visible:ring-[#C62828]/40'
      : intent === 'choice'
      ? 'border border-[#D5D7D5] bg-[#FFFFFF] text-[#111815] hover:bg-[#F5F6F5] dark:border-[#3A594D] dark:bg-[#193329] dark:text-[#F4F9F6] dark:hover:bg-[#204235] focus-visible:ring-[var(--primary)]/35'
      : 'bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-92 focus-visible:ring-[var(--primary)]/40';

  const safeClasses =
    'border border-[#D5D7D5] bg-[#FFFFFF] text-[#111815] hover:bg-[#F5F6F5] dark:border-[#3A594D] dark:bg-transparent dark:text-[#F4F9F6] dark:hover:bg-white/8 focus-visible:ring-[var(--primary)]/30';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4"
      role="presentation"
    >
      {/* Quiet dark backdrop */}
      <div
        className="absolute inset-0 bg-black/45 transition-opacity"
        onClick={() => {
          if (!busy) onCancel();
        }}
        aria-hidden="true"
      />

      {/* Clean solid confirmation card — no decorations, no gradients, no centered text */}
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        dir={dir}
        className={`relative z-10 w-full max-w-[420px] rounded-[24px] bg-[#FFFFFF] p-6 shadow-[0_20px_56px_rgba(0,0,0,0.20)] dark:bg-[#12261F] dark:shadow-[0_24px_60px_rgba(0,0,0,0.62)] ${
          isRtl ? 'text-right font-arabic' : 'text-left'
        }`}
      >
        {/* Top Row: Verb+Noun title aligned to reading start, circular 32px X on opposite corner */}
        <div className="flex items-start justify-between gap-4">
          <h2
            id={titleId}
            className="text-[20px] font-bold leading-snug tracking-tight text-[#111815] dark:text-[#F4F9F6]"
          >
            {title}
          </h2>

          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label={isRtl ? 'إغلاق' : 'Fermer'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F1F2F1] text-[#6B726F] transition hover:bg-[#E6E8E6] hover:text-[#2E3532] disabled:opacity-50 dark:bg-white/10 dark:text-[#B8CEC4] dark:hover:bg-white/18"
          >
            <X className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </div>

        {/* Consequence description naming the exact object */}
        <div
          id={descId}
          className="mt-2.5 text-[15px] leading-relaxed text-[#5F6864] dark:text-[#C5DAD0]"
        >
          {description ? (
            description
          ) : (
            <p>
              {subject && (
                <>
                  <strong className="font-semibold text-[#1E2623] dark:text-[#F0F7F3]">
                    « {subject} »
                  </strong>{' '}
                </>
              )}
              {consequence}
            </p>
          )}
        </div>

        {/* Action buttons: aligned to reading end.
            In LTR: [Annuler] [Action] on bottom-right.
            In RTL: flex-row places first DOM item (إلغاء) on the right and second (action) on the left -> visual L-to-R: [Action] [إلغاء] on bottom-left. */}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-[10px]">
          <button
            ref={safeBtnRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={`inline-flex min-h-[46px] items-center justify-center rounded-[13px] px-4 text-[14.5px] font-semibold transition focus:outline-none focus-visible:ring-2 disabled:opacity-50 ${safeClasses}`}
          >
            {resolvedSafeLabel}
          </button>

          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`inline-flex min-h-[46px] items-center justify-center rounded-[13px] px-4 text-[14.5px] font-semibold transition focus:outline-none focus-visible:ring-2 disabled:opacity-60 ${confirmClasses}`}
          >
            {busy ? (isRtl ? 'جارٍ التنفيذ…' : 'Traitement…') : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
