'use client';

import { usePathname } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';

import { Brand } from './brand';
import { MenuIcon } from './menu-icon';

/** Open state for a menu. It closes by itself when the page changes. */
export function useMenuState(): [boolean, (open: boolean) => void] {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(pathname);
  if (seen !== pathname) {
    setSeen(pathname);
    setOpen(false);
  }
  return [open, setOpen];
}

/** Position of a link in the entrance: later links start a little later (see `.menu-item`). */
export function menuItemStyle(index: number): CSSProperties {
  return { '--i': index } as CSSProperties;
}

/**
 * The menu sheet. Put it inside a `Dialog.Root` that owns the open state, and give that root a
 * `Dialog.Trigger` that shows a `MenuIcon`. The sheet covers the whole screen, repeats the brand
 * and the button in the same corners as the header so nothing jumps, and its icon folds into the
 * cross just after it appears.
 */
export function FullScreenMenu({ open, children }: { open: boolean; children: ReactNode }) {
  // The icon is first drawn as bars, then flipped on the next frame so the fold is seen.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setArmed(true);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <Dialog.Portal>
      <Dialog.Content
        aria-describedby={undefined}
        className="menu-sheet bg-paper fixed inset-0 z-50 flex flex-col overflow-y-auto"
      >
        <Dialog.Title className="sr-only">Menu</Dialog.Title>
        <div className="mx-auto flex h-14 w-full max-w-6xl shrink-0 items-center justify-between px-4 sm:px-6">
          <Brand />
          <Dialog.Close
            aria-label="Close menu"
            className="text-muted hover:bg-raised hover:text-ink grid size-10 place-items-center rounded-lg transition-colors"
          >
            <MenuIcon open={open && armed} />
          </Dialog.Close>
        </div>
        <div className="mx-auto w-full max-w-6xl flex-1 px-4 pt-4 pb-10 sm:px-6">{children}</div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
