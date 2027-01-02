import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackHandler';

export interface PopoverMenuItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
  disabled?: boolean;
  destructive?: boolean;
  dividerBefore?: boolean;
  active?: boolean;
}

interface ActionPopoverMenuProps {
  menuId: string;
  ariaLabel: string;
  items: PopoverMenuItem[];
  triggerLabel?: string;
  customTrigger?: React.ReactNode;
  className?: string;
  buttonClassName?: string;
}

// Global coordinator ensuring at most ONE anchored three-dot menu is open across the app
let activeGlobalMenuId: string | null = null;
const menuListeners = new Set<(id: string | null) => void>();

function setGlobalOpenMenu(id: string | null) {
  activeGlobalMenuId = id;
  menuListeners.forEach((fn) => fn(id));
}

export const ActionPopoverMenu: React.FC<ActionPopoverMenuProps> = ({
  menuId,
  ariaLabel,
  items,
  triggerLabel,
  customTrigger,
  className = '',
  buttonClassName = '',
}) => {
  const [isOpen, setIsOpen] = useState(() => activeGlobalMenuId === menuId);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    originY: 'top' | 'bottom';
    originX: 'left' | 'right';
    maxHeight: number;
  } | null>(null);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const listener = (openId: string | null) => {
      setIsOpen(openId === menuId);
    };
    menuListeners.add(listener);
    return () => {
      menuListeners.delete(listener);
      if (activeGlobalMenuId === menuId) {
        activeGlobalMenuId = null;
      }
    };
  }, [menuId]);

  const closeMenu = useCallback(() => {
    if (activeGlobalMenuId === menuId) {
      setGlobalOpenMenu(null);
    } else {
      setIsOpen(false);
    }
  }, [menuId]);

  // Hardware/gesture Back button closes open menu cleanly
  useBackHandler(isOpen, `popover_${menuId}`, closeMenu);

  const computePosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isRtl =
      window.getComputedStyle(btn).direction === 'rtl' ||
      document.documentElement.dir === 'rtl';

    const menuWidth = Math.min(248, vw - 24);
    const estimatedItemH = 44;
    const estimatedH = Math.min(vh * 0.68, items.length * estimatedItemH + 20);

    const spaceBelow = vh - rect.bottom - 16;
    const spaceAbove = rect.top - 16;
    const openUpward = spaceBelow < estimatedH && spaceAbove > spaceBelow;

    const top = openUpward
      ? Math.max(12, rect.top - Math.min(estimatedH, spaceAbove) - 6)
      : Math.min(vh - 80, rect.bottom + 6);

    const maxHeight = Math.max(180, openUpward ? spaceAbove - 6 : spaceBelow - 6);

    // Align menu end-to-end with the three-dot trigger (right edge in LTR, left edge in RTL)
    let left = isRtl ? rect.left : rect.right - menuWidth;
    left = Math.max(12, Math.min(vw - menuWidth - 12, left));

    setCoords({
      top,
      left,
      originY: openUpward ? 'bottom' : 'top',
      originX: isRtl ? 'left' : 'right',
      maxHeight,
    });
  }, [items.length]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setCoords(null);
      return;
    }
    computePosition();

    // Refine vertical placement once actual DOM height is known
    const raf = window.requestAnimationFrame(() => {
      const btn = buttonRef.current;
      const menu = menuRef.current;
      if (!btn || !menu) return;
      const rect = btn.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();
      const vh = window.innerHeight;
      const spaceBelow = vh - rect.bottom - 16;
      const spaceAbove = rect.top - 16;
      const openUpward = spaceBelow < menuRect.height && spaceAbove > spaceBelow;

      setCoords((prev) => {
        if (!prev) return prev;
        const nextTop = openUpward
          ? Math.max(12, rect.top - menuRect.height - 6)
          : Math.min(vh - menuRect.height - 12, rect.bottom + 6);
        return {
          ...prev,
          top: nextTop,
          originY: openUpward ? 'bottom' : 'top',
        };
      });
    });

    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, computePosition]);

  useEffect(() => {
    if (!isOpen) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        menuRef.current?.contains(target) ||
        buttonRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeMenu();
        buttonRef.current?.focus();
      }
    };

    const onScrollOrResize = () => {
      computePosition();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [isOpen, closeMenu, computePosition]);

  return (
    <div
      data-no-drag="true"
      className={`relative shrink-0 ${className}`}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        ref={buttonRef}
        type="button"
        data-no-drag="true"
        aria-label={ariaLabel}
        title={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          if (isOpen) {
            closeMenu();
          } else {
            setGlobalOpenMenu(menuId);
          }
        }}
        className={
          customTrigger
            ? `flex items-center justify-center transition active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/35 ${buttonClassName}`
            : `flex h-11 items-center justify-center rounded-[14px] text-[var(--muted)] transition-colors hover:bg-[var(--surface-variant)] hover:text-[var(--ink)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35 ${
                triggerLabel ? 'px-2.5 gap-1 text-xs font-semibold text-[var(--ink)]' : 'w-11'
              } ${
                isOpen ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : ''
              } ${buttonClassName}`
        }
      >
        {customTrigger ? (
          customTrigger
        ) : (
          <>
            {triggerLabel && <span>{triggerLabel}</span>}
            <MoreVertical className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
          </>
        )}
      </button>

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-no-drag="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: 'min(248px, calc(100vw - 24px))',
              maxHeight: `${coords.maxHeight}px`,
              transformOrigin: `${coords.originY} ${coords.originX}`,
            }}
            className="liquid-glass-modal z-[110] overflow-y-auto overscroll-contain rounded-[20px] p-1.5 text-[var(--ink)] mc-menu-spring"
          >
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <React.Fragment key={item.id}>
                  {item.dividerBefore && (
                    <div
                      role="separator"
                      className="my-1 border-t border-[var(--outline)]"
                    />
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (item.disabled) return;
                      closeMenu();
                      item.onSelect();
                    }}
                    className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-start text-[13.5px] font-medium transition-colors ${
                      item.disabled
                        ? 'cursor-not-allowed opacity-40'
                        : item.destructive
                        ? 'text-[var(--mistake)] hover:bg-[var(--mistake-soft)] active:bg-[var(--mistake-soft)]'
                        : item.active
                        ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)] hover:opacity-92'
                        : 'text-[var(--ink)] hover:bg-[var(--surface-variant)] active:bg-[var(--surface-variant)]'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        item.destructive
                          ? 'text-[var(--mistake)]'
                          : item.active
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--muted)]'
                      }`}
                    />
                    <span className="min-w-0 flex-1 leading-snug">{item.label}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};
