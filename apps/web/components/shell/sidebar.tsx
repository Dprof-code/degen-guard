'use client';

import { usePathname } from 'next/navigation';

import { useNotifications } from '@/components/alerts/notification-bell';
import { ADMIN_NAV, PRIMARY_NAV, SECONDARY_NAV, isActive, type NavItem } from '@/lib/nav';
import { Brand } from './brand';
import { menuItemStyle } from './full-screen-menu';
import { SideLink } from './nav-link';

function Group({
  label,
  items,
  unread,
  onNavigate,
  large = false,
  startIndex = 0,
}: {
  label?: string;
  items: NavItem[];
  unread: number;
  onNavigate?: () => void;
  large?: boolean;
  /** Where this group starts in the menu's staggered entrance. */
  startIndex?: number;
}) {
  const pathname = usePathname();
  return (
    <div>
      {label && (
        <p
          className={
            large
              ? 'text-muted px-4 pt-2 pb-1 text-sm font-semibold'
              : 'text-muted px-3 pb-1 text-xs font-semibold'
          }
        >
          {label}
        </p>
      )}
      <ul className="space-y-0.5">
        {items.map((item, index) => (
          <li
            key={item.href}
            className={large ? 'menu-item' : undefined}
            style={large ? menuItemStyle(startIndex + index) : undefined}
          >
            <SideLink
              item={item}
              active={isActive(pathname, item)}
              unread={unread}
              onNavigate={onNavigate}
              large={large}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** All signed-in destinations. Used as the desktop sidebar and inside the mobile drawer. */
export function NavGroups({
  admin,
  onNavigate,
  large = false,
}: {
  admin: boolean;
  onNavigate?: () => void;
  large?: boolean;
}) {
  const unread = useNotifications().data?.unread ?? 0;
  return (
    <div className="space-y-5">
      <Group items={PRIMARY_NAV} unread={unread} onNavigate={onNavigate} large={large} />
      <Group
        label="Account"
        items={SECONDARY_NAV}
        unread={unread}
        onNavigate={onNavigate}
        large={large}
        startIndex={PRIMARY_NAV.length}
      />
      {admin && (
        <Group
          label="Admin"
          items={ADMIN_NAV}
          unread={unread}
          onNavigate={onNavigate}
          large={large}
          startIndex={PRIMARY_NAV.length + SECONDARY_NAV.length}
        />
      )}
    </div>
  );
}

export function Sidebar({ admin }: { admin: boolean }) {
  return (
    <aside className="border-line bg-paper sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r lg:flex">
      <div className="border-line flex h-14 items-center border-b px-5">
        <Brand />
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4">
        <NavGroups admin={admin} />
      </nav>
      <p className="border-line text-muted border-t px-5 py-3 text-xs">
        Analysis only. DegenGuard never trades or holds funds.
      </p>
    </aside>
  );
}
