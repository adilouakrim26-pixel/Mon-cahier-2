import { useEffect, useRef } from 'react';

interface LayerEntry {
  id: string;
  onBack: () => void;
}

const layerStack: LayerEntry[] = [];
let listenerAttached = false;
let suppressPopCount = 0;

function handleGlobalPopState() {
  if (suppressPopCount > 0) {
    suppressPopCount -= 1;
    return;
  }
  const top = layerStack.pop();
  if (top) {
    top.onBack();
  }
}

function ensureListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;
  window.addEventListener('popstate', handleGlobalPopState);
}

/**
 * Integrates any overlay/view layer (Focus Mode, Lesson Reader, Quiz, Sheet, non-home Tab)
 * with the phone's hardware/gesture Back button via History API so pressing Back pops the
 * topmost UI layer instead of exiting the PWA.
 */
export function useBackHandler(active: boolean, id: string, onBack: () => void) {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    ensureListener();

    const entryId = `${id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const entry: LayerEntry = {
      id: entryId,
      onBack: () => onBackRef.current(),
    };

    layerStack.push(entry);
    try {
      window.history.pushState({ mcLayer: entryId }, '');
    } catch {
      // Ignore restricted history contexts
    }

    return () => {
      const idx = layerStack.findIndex((item) => item.id === entryId);
      if (idx !== -1) {
        // Layer was closed via an in-app button rather than hardware Back:
        // remove from stack and quietly rewind the pushed history entry.
        layerStack.splice(idx, 1);
        const state = window.history.state as { mcLayer?: string } | null;
        if (state?.mcLayer === entryId) {
          suppressPopCount += 1;
          try {
            window.history.back();
          } catch {
            suppressPopCount = Math.max(0, suppressPopCount - 1);
          }
        }
      }
    };
  }, [active, id]);
}
