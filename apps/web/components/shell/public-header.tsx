'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { useState } from 'react';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/cn';
import { PUBLIC_NAV } from '@/lib/nav';
import { Brand } from './brand';
import { ConnectWalletPill } from './connect-wallet-pill';

/** Guest header: simple links, one quiet sign-in, one clear call to action. */
export function PublicHeader({ showActions }: { showActions: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const next = `/login?next=${encodeURIComponent(pathname)}`;

  return (
    <header className="border-line bg-paper/90 sticky top-0 z-30 border-b backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <Brand />
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {PUBLIC_NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  active ? 'bg-raised text-ink' : 'text-muted hover:text-ink',
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {showActions && pathname !== '/login' && (
            <>
              <Link
                href={next}
                className="text-muted hover:text-ink hidden rounded-md px-3 py-1.5 text-sm font-medium sm:inline"
              >
                Sign in
              </Link>
              <ConnectWalletPill />
              <Link
                href="/login"
                className="bg-brand hover:bg-brand-strong hidden rounded-lg sm:inline-block px-4 py-2 text-sm font-semibold text-white transition-colors"
              >
                Get started
              </Link>
            </>
          )}
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger
              aria-label="Open menu"
              className="text-muted hover:bg-raised grid size-10 place-items-center rounded-lg md:hidden"
            >
              <Icon name="menu" className="text-xl" />
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
              <Dialog.Content
                aria-describedby={undefined}
                className="border-line bg-surface fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col border-l p-4 shadow-2xl"
              >
                <div className="flex items-center justify-between pb-4">
                  <Dialog.Title className="font-display text-lg font-bold">Menu</Dialog.Title>
                  <Dialog.Close
                    className="text-muted hover:bg-raised grid size-10 place-items-center rounded-lg"
                    aria-label="Close menu"
                  >
                    <Icon name="close" />
                  </Dialog.Close>
                </div>
                <nav aria-label="Menu" className="flex flex-col gap-1">
                  {PUBLIC_NAV.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => {
                        setOpen(false);
                      }}
                      className="hover:bg-raised flex min-h-11 items-center rounded-lg px-3 font-medium"
                    >
                      {item.label}
                    </Link>
                  ))}
                  {showActions && (
                    <Link
                      href="/login"
                      onClick={() => {
                        setOpen(false);
                      }}
                      className="bg-brand mt-2 flex min-h-11 items-center justify-center rounded-lg px-3 font-semibold text-white sm:hidden"
                    >
                      Get started
                    </Link>
                  )}
                  {showActions && (
                    <Link
                      href={next}
                      onClick={() => {
                        setOpen(false);
                      }}
                      className="hover:bg-raised flex min-h-11 items-center rounded-lg px-3 font-medium"
                    >
                      Sign in
                    </Link>
                  )}
                </nav>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </div>
    </header>
  );
}
