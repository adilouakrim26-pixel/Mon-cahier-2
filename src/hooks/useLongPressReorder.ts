import React, { useCallback, useEffect, useRef, useState } from 'react';

const LONG_PRESS_MS_TOUCH = 185;
const LONG_PRESS_MS_MOUSE = 130;
const SCROLL_CANCEL_THRESHOLD_PX = 8;

interface ActiveDragState {
  draggingId: string;
  originIndex: number;
  targetIndex: number;
  rects: DOMRect[];
  offsetX: number;
  offsetY: number;
  initialScrollTop: number;
  justDroppedId: string | null;
}

interface UseLongPressReorderOptions<T extends { id: string }> {
  items: T[];
  disabled?: boolean;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  onCommitOrder: (orderedIds: string[]) => void;
}

function getScrollTop(container: HTMLElement | null): number {
  return container ? container.scrollTop : window.scrollY;
}

function applyScrollDelta(container: HTMLElement | null, deltaY: number): void {
  if (container) {
    container.scrollTop += deltaY;
  } else {
    window.scrollBy(0, deltaY);
  }
}

export function useLongPressReorder<T extends { id: string }>({
  items,
  disabled = false,
  scrollContainerRef,
  onCommitOrder,
}: UseLongPressReorderOptions<T>) {
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const floatingElRef = useRef<HTMLDivElement | null>(null);
  const pointerPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const timerRef = useRef<number | null>(null);
  const moveRafRef = useRef<number | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onCommitRef = useRef(onCommitOrder);
  onCommitRef.current = onCommitOrder;

  const pendingPressRef = useRef<{
    id: string;
    index: number;
    startX: number;
    startY: number;
    pointerId: number;
  } | null>(null);

  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const dragStateRef = useRef<ActiveDragState | null>(null);
  dragStateRef.current = dragState;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopMoveRaf = useCallback(() => {
    if (moveRafRef.current !== null) {
      window.cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
  }, []);

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const registerItemRef = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      if (el) itemRefs.current.set(id, el);
      else itemRefs.current.delete(id);
    },
    []
  );

  const registerFloatingRef = useCallback((el: HTMLDivElement | null) => {
    floatingElRef.current = el;
  }, []);

  // Direct hit-test against original slot rects first, then smooth nearest-center fallback
  const computeTargetIndex = useCallback(
    (rects: DOMRect[], pointerX: number, pointerY: number, scrollOffset: number, fallback: number) => {
      const yInStartSpace = pointerY + scrollOffset;

      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (
          r.width > 0 &&
          pointerX >= r.left &&
          pointerX <= r.right &&
          yInStartSpace >= r.top &&
          yInStartSpace <= r.bottom
        ) {
          return i;
        }
      }

      let bestIdx = fallback;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (r.width === 0) continue;
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dist = Math.hypot(pointerX - cx, yInStartSpace - cy);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return bestIdx;
    },
    []
  );

  const finishDrag = useCallback(
    (commit: boolean) => {
      clearTimer();
      stopMoveRaf();
      stopAutoScroll();
      pendingPressRef.current = null;

      const current = dragStateRef.current;
      if (!current) return;

      suppressClickUntilRef.current = Date.now() + 240;

      if (commit && current.originIndex !== current.targetIndex) {
        const ids = itemsRef.current.map((item) => item.id);
        const [moved] = ids.splice(current.originIndex, 1);
        ids.splice(current.targetIndex, 0, moved);
        onCommitRef.current(ids);
      }

      const settledId = current.draggingId;
      dragStateRef.current = null;
      setDragState({
        draggingId: '',
        originIndex: -1,
        targetIndex: -1,
        rects: [],
        offsetX: 0,
        offsetY: 0,
        initialScrollTop: 0,
        justDroppedId: settledId,
      });

      window.setTimeout(() => {
        setDragState((prev) => (prev && !prev.draggingId ? null : prev));
      }, 190);
    },
    [clearTimer, stopAutoScroll, stopMoveRaf]
  );

  const syncFloatingTransform = useCallback(() => {
    const el = floatingElRef.current;
    const active = dragStateRef.current;
    if (!el || !active?.draggingId) return;
    const originRect = active.rects[active.originIndex];
    if (!originRect) return;
    const dx = pointerPosRef.current.x - active.offsetX - originRect.left;
    const dy = pointerPosRef.current.y - active.offsetY - originRect.top;
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(1.03) rotate(0.4deg)`;
  }, []);

  // Lock page scrolling & track pointer directly on GPU layer at 60fps
  useEffect(() => {
    if (!dragState?.draggingId) return;

    const scrollEl = scrollContainerRef?.current ?? null;
    const prevBodyOverflow = document.body.style.overflow;
    const prevElOverflow = scrollEl ? scrollEl.style.overflow : '';

    const handleMove = (clientX: number, clientY: number) => {
      const active = dragStateRef.current;
      if (!active?.draggingId) return;

      pointerPosRef.current = { x: clientX, y: clientY };

      if (moveRafRef.current === null) {
        moveRafRef.current = window.requestAnimationFrame(() => {
          moveRafRef.current = null;
          syncFloatingTransform();
        });
      }

      const currentScroll = getScrollTop(scrollEl);
      const scrollDelta = currentScroll - active.initialScrollTop;
      const nextTarget = computeTargetIndex(
        active.rects,
        clientX,
        clientY,
        scrollDelta,
        active.targetIndex
      );

      if (nextTarget !== active.targetIndex) {
        active.targetIndex = nextTarget;
        try {
          navigator.vibrate?.(6);
        } catch {
          // Ignore unsupported environments
        }
        setDragState((prev) =>
          prev && prev.draggingId ? { ...prev, targetIndex: nextTarget } : prev
        );
      }
    };

    const onWindowPointerMove = (e: PointerEvent) => {
      handleMove(e.clientX, e.clientY);
    };

    const onWindowTouchMove = (e: TouchEvent) => {
      if (!dragStateRef.current?.draggingId || e.touches.length === 0) return;
      e.preventDefault();
      const t = e.touches[0];
      handleMove(t.clientX, t.clientY);
    };

    const onEnd = () => finishDrag(true);
    const onCancel = () => finishDrag(false);

    // Smooth edge auto-scroll when dragging near viewport/container bounds
    const runEdgeScroll = () => {
      const active = dragStateRef.current;
      if (!active?.draggingId) return;

      const boundsTop = scrollEl ? scrollEl.getBoundingClientRect().top : 0;
      const boundsBottom = scrollEl ? scrollEl.getBoundingClientRect().bottom : window.innerHeight;
      const topZone = boundsTop + 72;
      const bottomZone = boundsBottom - 90;
      const py = pointerPosRef.current.y;

      let speed = 0;
      if (py < topZone) {
        const ratio = Math.min(1, (topZone - py) / 72);
        speed = -Math.max(3, Math.round(ratio * 8));
      } else if (py > bottomZone) {
        const ratio = Math.min(1, (py - bottomZone) / 90);
        speed = Math.max(3, Math.round(ratio * 8));
      }

      if (speed !== 0) {
        applyScrollDelta(scrollEl, speed);
        const scrollDelta = getScrollTop(scrollEl) - active.initialScrollTop;
        const nextTarget = computeTargetIndex(
          active.rects,
          pointerPosRef.current.x,
          py,
          scrollDelta,
          active.targetIndex
        );
        if (nextTarget !== active.targetIndex) {
          active.targetIndex = nextTarget;
          setDragState((prev) =>
            prev && prev.draggingId ? { ...prev, targetIndex: nextTarget } : prev
          );
        }
      }

      autoScrollRafRef.current = window.requestAnimationFrame(runEdgeScroll);
    };

    document.body.style.overflow = 'hidden';
    if (scrollEl) scrollEl.style.overflow = 'hidden';

    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onCancel);
    autoScrollRafRef.current = window.requestAnimationFrame(runEdgeScroll);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      if (scrollEl) scrollEl.style.overflow = prevElOverflow;
      stopMoveRaf();
      stopAutoScroll();
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('touchmove', onWindowTouchMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onCancel);
    };
  }, [
    dragState?.draggingId,
    scrollContainerRef,
    computeTargetIndex,
    finishDrag,
    stopAutoScroll,
    stopMoveRaf,
    syncFloatingTransform,
  ]);

  // Cancel pending long-press whenever finger moves >8px (keeps native scroll effortless)
  useEffect(() => {
    const cancelIfMoved = (clientX: number, clientY: number) => {
      const p = pendingPressRef.current;
      if (!p) return;
      const dist = Math.hypot(clientX - p.startX, clientY - p.startY);
      if (dist > SCROLL_CANCEL_THRESHOLD_PX) {
        clearTimer();
        pendingPressRef.current = null;
      }
    };

    const onPtrMove = (e: PointerEvent) => cancelIfMoved(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) cancelIfMoved(e.touches[0].clientX, e.touches[0].clientY);
    };
    const onUp = () => {
      if (!dragStateRef.current?.draggingId) {
        clearTimer();
        pendingPressRef.current = null;
      }
    };

    window.addEventListener('pointermove', onPtrMove, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onUp, { passive: true });
    window.addEventListener('touchend', onUp, { passive: true });
    window.addEventListener('touchcancel', onUp, { passive: true });

    return () => {
      window.removeEventListener('pointermove', onPtrMove);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('touchend', onUp);
      window.removeEventListener('touchcancel', onUp);
    };
  }, [clearTimer]);

  const startDragImmediately = useCallback(
    (id: string, index: number, startX: number, startY: number) => {
      const currentItems = itemsRef.current;
      const rects = currentItems.map((item) => {
        const el = itemRefs.current.get(item.id);
        return el ? el.getBoundingClientRect() : new DOMRect();
      });
      const cardRect = rects[index];
      if (!cardRect || cardRect.width === 0) return;

      try {
        navigator.vibrate?.(14);
      } catch {
        // Ignore unsupported environments
      }

      pointerPosRef.current = { x: startX, y: startY };
      const scrollEl = scrollContainerRef?.current ?? null;
      const nextState: ActiveDragState = {
        draggingId: id,
        originIndex: index,
        targetIndex: index,
        rects,
        offsetX: startX - cardRect.left,
        offsetY: startY - cardRect.top,
        initialScrollTop: getScrollTop(scrollEl),
        justDroppedId: null,
      };
      dragStateRef.current = nextState;
      setDragState(nextState);
    },
    [scrollContainerRef]
  );

  const handleCardPointerDown = useCallback(
    (id: string, index: number, e: React.PointerEvent<HTMLElement>) => {
      if (disabled || itemsRef.current.length < 2) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-drag="true"]')) return;

      clearTimer();
      const startX = e.clientX;
      const startY = e.clientY;
      const isDirectHandle = Boolean(target?.closest('[data-drag-handle="true"]'));

      if (isDirectHandle) {
        pendingPressRef.current = null;
        startDragImmediately(id, index, startX, startY);
        return;
      }

      pendingPressRef.current = {
        id,
        index,
        startX,
        startY,
        pointerId: e.pointerId,
      };

      const delayMs = e.pointerType === 'mouse' ? LONG_PRESS_MS_MOUSE : LONG_PRESS_MS_TOUCH;
      timerRef.current = window.setTimeout(() => {
        const currentPending = pendingPressRef.current;
        if (!currentPending || currentPending.id !== id) return;
        pendingPressRef.current = null;
        startDragImmediately(id, index, currentPending.startX, currentPending.startY);
      }, delayMs);
    },
    [disabled, clearTimer, startDragImmediately]
  );

  const shouldSuppressClick = useCallback(
    () => Boolean(dragStateRef.current?.draggingId) || Date.now() < suppressClickUntilRef.current,
    []
  );

  const getItemProps = useCallback(
    (id: string, index: number) => {
      const isDraggingAny = Boolean(dragState?.draggingId);
      const isDraggedItem = dragState?.draggingId === id;
      const wasJustDropped = !isDraggingAny && dragState?.justDroppedId === id;

      let visualSlot = index;
      let style: React.CSSProperties | undefined;

      if (isDraggingAny && dragState && dragState.rects[index]) {
        const { originIndex, targetIndex, rects } = dragState;
        if (index === originIndex) {
          visualSlot = targetIndex;
        } else if (originIndex < targetIndex && index > originIndex && index <= targetIndex) {
          visualSlot = index - 1;
        } else if (originIndex > targetIndex && index >= targetIndex && index < originIndex) {
          visualSlot = index + 1;
        }

        const fromRect = rects[index];
        const toRect = rects[visualSlot] || fromRect;
        const dx = toRect.left - fromRect.left;
        const dy = toRect.top - fromRect.top;

        style = {
          transform: `translate3d(${dx}px, ${dy}px, 0)`,
          transition: isDraggedItem
            ? 'none'
            : 'transform 165ms cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'transform',
          userSelect: 'none',
          touchAction: 'none',
        };
      } else if (wasJustDropped) {
        style = {
          animation: 'mcDropBounce 170ms cubic-bezier(0.22, 1, 0.36, 1)',
        };
      }

      return {
        ref: registerItemRef(id),
        onPointerDown: (e: React.PointerEvent<HTMLElement>) => handleCardPointerDown(id, index, e),
        onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
          if (pendingPressRef.current || dragStateRef.current?.draggingId) {
            e.preventDefault();
          }
        },
        style,
        isDraggedItem,
        visualIndex: visualSlot,
      };
    },
    [dragState, registerItemRef, handleCardPointerDown]
  );

  const originRect =
    dragState?.draggingId ? dragState.rects[dragState.originIndex] : null;
  const floatingOverlayStyle: React.CSSProperties | null =
    dragState?.draggingId && originRect
      ? {
          position: 'fixed',
          top: `${originRect.top}px`,
          left: `${originRect.left}px`,
          width: `${originRect.width}px`,
          height: `${originRect.height}px`,
          transform: `translate3d(${
            pointerPosRef.current.x - dragState.offsetX - originRect.left
          }px, ${
            pointerPosRef.current.y - dragState.offsetY - originRect.top
          }px, 0) scale(1.03) rotate(0.4deg)`,
          boxShadow:
            '0 22px 46px -12px rgba(4, 24, 13, 0.30), 0 8px 18px -6px rgba(4, 24, 13, 0.14)',
          willChange: 'transform',
          zIndex: 95,
          pointerEvents: 'none',
          userSelect: 'none',
          touchAction: 'none',
        }
      : null;

  const draggingItem = dragState?.draggingId
    ? items.find((i) => i.id === dragState.draggingId) || null
    : null;

  return {
    isDragging: Boolean(dragState?.draggingId),
    draggingItem,
    draggingTargetIndex: dragState?.draggingId ? dragState.targetIndex : -1,
    draggingVisualNumber: dragState?.draggingId ? dragState.targetIndex + 1 : 0,
    registerFloatingRef,
    floatingOverlayStyle,
    getItemProps,
    shouldSuppressClick,
  };
}
