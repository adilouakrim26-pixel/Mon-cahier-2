import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface GlassSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/**
 * Reusable iPhone-style Liquid Glass bottom sheet / modal.
 * - Refractive translucent frosted glass with subtle specular wave highlights
 * - Swipe-down-to-dismiss gesture from the top drag handle or header
 * - Keyboard-safe sizing using visualViewport so inputs stay clearly visible
 * - Smooth spring enter & exit animations
 */
export const GlassSheet: React.FC<GlassSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-[440px]',
  children,
  footer,
}) => {
  const [rendered, setRendered] = useState(open);
  const [visible, setVisible] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);

  const startYRef = useRef<number | null>(null);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);

  // Smooth mount / unmount choreography
  useEffect(() => {
    if (open) {
      setRendered(true);
      setDragY(0);
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setVisible(true));
      });
      return () => window.cancelAnimationFrame(raf);
    } else {
      setVisible(false);
      setKeyboardOffset(0);
      const timer = window.setTimeout(() => setRendered(false), 260);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  // Escape key closes sheet
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Lock background scroll while sheet is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Adapt cleanly when mobile virtual keyboard opens (visualViewport)
  useEffect(() => {
    if (!open || !window.visualViewport) return;
    const vv = window.visualViewport;

    const handleResize = () => {
      const hiddenBottom = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffset(hiddenBottom > 60 ? hiddenBottom : 0);
    };

    handleResize();
    vv.addEventListener('resize', handleResize);
    vv.addEventListener('scroll', handleResize);
    return () => {
      vv.removeEventListener('resize', handleResize);
      vv.removeEventListener('scroll', handleResize);
    };
  }, [open]);

  const handleDragStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // Do not start drag if user tapped the close button
    if ((e.target as HTMLElement).closest('button')) return;
    startYRef.current = e.clientY;
    pointerIdRef.current = e.pointerId;
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
  }, []);

  const handleDragMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (startYRef.current === null) return;
    const delta = e.clientY - startYRef.current;
    if (delta > 0) {
      setDragY(delta);
    } else {
      // Soft resistance upward
      setDragY(delta * 0.14);
    }
  }, []);

  const handleDragEnd = useCallback(() => {
    if (startYRef.current === null) return;
    const shouldClose = dragY > 88;
    startYRef.current = null;
    pointerIdRef.current = null;
    setDragging(false);
    if (shouldClose) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
  }, [dragY, onClose]);

  if (!rendered) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-5"
      style={{
        paddingBottom: keyboardOffset > 0 ? `${keyboardOffset}px` : undefined,
        transition: 'padding-bottom 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Quiet dim backdrop */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 bg-[#1D2521]/30 backdrop-blur-[6px] transition-opacity duration-200 dark:bg-black/62 ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Calm Paper Sheet */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: visible
            ? `translate3d(0, ${dragY}px, 0) scale(1)`
            : 'translate3d(0, 36px, 0) scale(0.985)',
          opacity: visible ? Math.max(0.45, 1 - dragY / 380) : 0,
          transition: dragging
            ? 'none'
            : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms cubic-bezier(0.22, 1, 0.36, 1)',
          maxHeight:
            keyboardOffset > 0
              ? `calc(100dvh - ${keyboardOffset + 20}px)`
              : 'min(88dvh, 720px)',
          paddingBottom: keyboardOffset > 0 ? '10px' : 'max(14px, env(safe-area-inset-bottom))',
        }}
        className={`liquid-sheet relative z-10 flex w-full ${maxWidthClass} flex-col overflow-hidden rounded-t-[24px] sm:rounded-[24px]`}
      >
        {/* Swipeable Top Handle + Header */}
        <div
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
          className="relative z-20 shrink-0 cursor-grab select-none touch-none border-b border-[var(--outline)] bg-[var(--surface-warm)] px-5 pt-2.5 pb-3 active:cursor-grabbing dark:bg-[var(--surface)]"
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--ink)]/18 dark:bg-white/24" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-editorial text-[20px] font-bold leading-tight text-[var(--ink)]">
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 text-xs text-[var(--muted)]">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-variant)] text-[var(--ink)] transition hover:opacity-85 active:scale-95"
            >
              <X className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          ref={bodyScrollRef}
          className="relative z-10 flex-1 overflow-y-auto overscroll-contain px-5 pt-3 pb-6"
        >
          {children}
        </div>

        {/* Optional Pinned Footer */}
        {footer && (
          <div className="relative z-10 shrink-0 px-5 pt-2.5 pb-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
