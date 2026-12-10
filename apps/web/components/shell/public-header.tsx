'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Dialog } from 'radix-ui';

import { cn } from '@/lib/cn';
import { PUBLIC_NAV } from '@/lib/nav';
import { Brand } from './brand';
import { ConnectWalletPill } from './connect-wallet-pill';
import { FullScreenMenu, menuItemStyle, useMenuState } from './full-screen-menu';
import { MenuIcon } from './menu-icon';
import { ThemeToggle } from './theme-toggle';

/** Guest header: simple links, one quiet sign-in, one clear call to action. */
export function PublicHeader({ showActions }: { showActions: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useMenuState();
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
          <ThemeToggle />
          {showActions && <ConnectWalletPill />}
          {showActions && pathname !== '/login' && (
            <Link
              href={next}
              className="bg-brand hover:bg-brand-strong hidden rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors sm:inline-block"
            >
              Get started
            </Link>
          )}
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger
              aria-label="Open menu"
              className="text-muted hover:bg-raised hover:text-ink grid size-10 place-items-center rounded-lg transition-colors md:hidden"
            >
              <MenuIcon open={open} />
            </Dialog.Trigger>
            <FullScreenMenu open={open}>
              <nav aria-label="Menu" className="flex flex-col">
                {PUBLIC_NAV.map((item, index) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    style={menuItemStyle(index)}
                    onClick={() => {
                      setOpen(false);
                    }}
                    className="menu-item border-line font-display hover:text-accent flex min-h-16 items-center border-b text-3xl font-bold tracking-tight transition-colors"
                  >
                    {item.label}
                  </Link>
                ))}
                {showActions && (
                  <Link
                    href={next}
                    style={menuItemStyle(PUBLIC_NAV.length)}
                    onClick={() => {
                      setOpen(false);
                    }}
                    className="menu-item bg-brand hover:bg-brand-strong mt-8 flex min-h-12 items-center justify-center rounded-lg px-3 text-lg font-semibold text-white transition-colors sm:hidden"
                  >
                    Get started
                  </Link>
                )}
              </nav>
            </FullScreenMenu>
          </Dialog.Root>
        </div>
      </div>
    </header>
  );
}
