'use client';

import { useEffect } from 'react';

/**
 * One listener for the whole app: while the pointer moves over a `.cell`, that cell learns where
 * the pointer is, so its glow can follow. Cells need no handler of their own.
 */
export function PointerGlow() {
  useEffect(() => {
    function move(event: PointerEvent) {
      if (event.pointerType === 'touch') return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const cell = target.closest<HTMLElement>('.cell');
      if (!cell) return;
      const box = cell.getBoundingClientRect();
      cell.style.setProperty('--mx', `${String(event.clientX - box.left)}px`);
      cell.style.setProperty('--my', `${String(event.clientY - box.top)}px`);
    }
    document.addEventListener('pointermove', move, { passive: true });
    return () => {
      document.removeEventListener('pointermove', move);
    };
  }, []);
  return null;
}
