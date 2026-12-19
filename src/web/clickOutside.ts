import { useEffect, useRef } from 'react';

/** Things that float over the page: pressing them isn't leaving what is under them. */
const FLOATING = '.toast, .overlay, .drop-tray, .board-drop';

/**
 * Calls `onOutside` after a click that began outside of `isInside`. It runs once the click has done its own work,
 * so nothing moves away from under the pointer, and dragging a text selection out of a field doesn't count.
 */
export const useClickOutside = (active: boolean, isInside: (target: Element) => boolean, onOutside: () => void) => {
  const latest = useRef({ isInside, onOutside });
  latest.current = { isInside, onOutside };
  useEffect(() => {
    if (!active) return;
    let began: (() => void) | null = null;
    const onDown = (e: PointerEvent) => {
      const target = e.target;
      const outside = target instanceof Element && target.closest(FLOATING) === null && !latest.current.isInside(target);
      // The click may render something new before it gets here; what it left is what was there when it began.
      began = outside ? latest.current.onOutside : null;
    };
    const onClick = () => {
      began?.();
      began = null;
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('click', onClick);
    };
  }, [active]);
};
