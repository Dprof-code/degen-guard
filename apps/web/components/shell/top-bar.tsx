'use client';

import Link from 'next/link';

import { useNotifications } from '@/components/alerts/notification-bell';
import { PasteAddressBox } from '@/components/paste-address-box';
import { Icon } from '@/components/ui/icon';
import { Brand } from './brand';
import { ConnectWalletPill } from './connect-wallet-pill';
import { UnreadCount } from './nav-link';
import { ThemeToggle } from './theme-toggle';
import { UserMenu } from './user-menu';

/** Signed-in utility bar: search by address, alerts, account. Brand shows only where there is no sidebar. */
export function TopBar({ name }: { name: string }) {
  const unread = useNotifications().data?.unread ?? 0;
  return (
    <header className="border-line bg-paper/90 sticky top-0 z-20 flex h-14 items-center gap-3 border-b px-4 backdrop-blur sm:px-6">
      <div className="lg:hidden">
        <Brand compact />
      </div>
      <div className="flex-1">
        <PasteAddressBox variant="compact" />
      </div>
      <span className="border-line-strong text-muted hidden items-center gap-1.5 rounded-md border px-2 py-1 text-xs sm:inline-flex">
        <span aria-hidden className="size-1.5 rounded-full bg-[#9945ff]" />
        Solana
      </span>
      <Link
        href="/alerts"
        aria-label={unread > 0 ? `Alerts, ${String(unread)} unread` : 'Alerts'}
        className="text-muted hover:bg-raised hover:text-ink relative hidden size-10 place-items-center rounded-lg sm:grid lg:grid"
      >
        <Icon name="bell" className="text-xl" />
        {unread > 0 && (
          <span className="absolute top-0.5 right-0">
            <UnreadCount count={unread} />
          </span>
        )}
      </Link>
      <ThemeToggle className="hidden sm:grid" />
      <ConnectWalletPill />
      <UserMenu name={name} />
    </header>
  );
}
