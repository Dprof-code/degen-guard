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
    <header className="border-line bg-paper/80 sticky top-0 z-30 border-b backdrop-blur-xl">
      <div className="border-line mx-auto flex h-14 max-w-[1180px] items-stretch border-x">
        <div className="flex items-center px-4 sm:px-6">
          <Brand />
        </div>
        <nav aria-label="Main" className="ml-auto hidden items-stretch md:flex">
          {PUBLIC_NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex items-center px-4 text-sm font-medium transition-colors',
                  'after:bg-accent after:absolute after:inset-x-4 after:bottom-0 after:h-0.5 after:origin-left after:transition-transform after:duration-300',
                  active
                    ? 'text-ink after:scale-x-100'
                    : 'text-muted hover:text-ink after:scale-x-0 hover:after:scale-x-100',
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-line flex items-center gap-2 px-3 md:ml-0 md:border-l max-md:ml-auto sm:px-4">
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
