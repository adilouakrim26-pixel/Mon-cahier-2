import { useEffect, useState } from 'react';

/**
 * Detects whether a mobile virtual keyboard is currently open using `visualViewport`
 * so bottom tab bars / fixed thumb CTAs never overlap active text inputs.
 */
export function useKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isTouchLike = window.matchMedia('(max-width: 1023px)').matches;
    if (!isTouchLike) return;

    const vv = window.visualViewport;
    if (vv) {
      const checkViewport = () => {
        const occluded = window.innerHeight - vv.height;
        setKeyboardOpen(occluded > 130);
      };
      checkViewport();
      vv.addEventListener('resize', checkViewport);
      return () => vv.removeEventListener('resize', checkViewport);
    }

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        setKeyboardOpen(true);
      }
    };
    const onFocusOut = () => setKeyboardOpen(false);
    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusout', onFocusOut);
    return () => {
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  return keyboardOpen;
}
