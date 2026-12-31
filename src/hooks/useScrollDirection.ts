import { useEffect, useRef, useState } from 'react';

/**
 * Returns true when the top bar should be hidden (user scrolled down past threshold),
 * and false when scrolling up or near the top of the page.
 */
export function useScrollDirection(threshold = 64): boolean {
  const [hidden, setHidden] = useState(false);
  const lastYRef = useRef(0);
  const tickingRef = useRef(false);

  useEffect(() => {
    lastYRef.current = window.scrollY || 0;

    const update = () => {
      const currentY = Math.max(0, window.scrollY || 0);
      const delta = currentY - lastYRef.current;

      if (currentY <= threshold) {
        setHidden(false);
      } else if (delta > 10) {
        setHidden(true);
      } else if (delta < -8) {
        setHidden(false);
      }

      lastYRef.current = currentY;
      tickingRef.current = false;
    };

    const onScroll = () => {
      if (!tickingRef.current) {
        tickingRef.current = true;
        window.requestAnimationFrame(update);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [threshold]);

  return hidden;
}
