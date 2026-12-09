'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Dialog } from 'radix-ui';
import { useState } from 'react';

import { useNotifications } from '@/components/alerts/notification-bell';
import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/cn';
import { BOTTOM_NAV, isActive } from '@/lib/nav';
import { Brand } from './brand';
import { UnreadCount } from './nav-link';
import { NavGroups } from './sidebar';

/** Phones: five reachable destinations at the thumb, everything else in a drawer. */
export function MobileNav({ admin }: { admin: boolean }) {
  const pathname = usePathname();
  const unread = useNotifications().data?.unread ?? 0;
  const [open, setOpen] = useState(false);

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
          <Icon name="menu" className="text-xl" />
          More
        </Dialog.Trigger>
      </nav>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="border-line bg-surface fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r p-4 shadow-2xl"
        >
          <div className="flex items-center justify-between pb-4">
            <Brand />
            <Dialog.Close
              className="text-muted hover:bg-raised grid size-10 place-items-center rounded-lg"
              aria-label="Close menu"
            >
              <Icon name="close" />
            </Dialog.Close>
          </div>
          <Dialog.Title className="sr-only">Menu</Dialog.Title>
          <div className="flex-1 overflow-y-auto">
            <NavGroups
              admin={admin}
              onNavigate={() => {
                setOpen(false);
              }}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
