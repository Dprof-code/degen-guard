'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Dialog } from 'radix-ui';

import { useNotifications } from '@/components/alerts/notification-bell';
import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/cn';
import { BOTTOM_NAV, isActive } from '@/lib/nav';
import { FullScreenMenu, useMenuState } from './full-screen-menu';
import { MenuIcon } from './menu-icon';
import { UnreadCount } from './nav-link';
import { NavGroups } from './sidebar';

/** Phones: five reachable destinations at the thumb, everything else in a full-screen menu. */
export function MobileNav({ admin }: { admin: boolean }) {
  const pathname = usePathname();
  const unread = useNotifications().data?.unread ?? 0;
  const [open, setOpen] = useMenuState();

  const tab =
    'relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium';
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <nav
        aria-label="Main"
        className="border-line bg-surface/95 fixed inset-x-0 bottom-0 z-30 flex border-t pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        {BOTTOM_NAV.map((item) => {
          const active = isActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(tab, active ? 'text-accent' : 'text-muted')}
            >
              <span className="relative">
                <Icon name={item.icon} className="text-xl" />
                {item.unread === true && unread > 0 && (
                  <span className="absolute -top-1.5 -right-3">
                    <UnreadCount count={unread} />
                  </span>
                )}
              </span>
              {item.label}
              {active && (
                <span aria-hidden className="bg-accent absolute top-0 h-0.5 w-8 rounded-full" />
              )}
            </Link>
          );
        })}
        <Dialog.Trigger className={cn(tab, 'text-muted')}>
          <MenuIcon open={open} />
          More
        </Dialog.Trigger>
      </nav>

      <FullScreenMenu open={open}>
        <NavGroups
          admin={admin}
          large
          onNavigate={() => {
            setOpen(false);
          }}
        />
      </FullScreenMenu>
    </Dialog.Root>
  );
}
