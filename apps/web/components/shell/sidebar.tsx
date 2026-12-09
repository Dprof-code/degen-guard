'use client';

import { usePathname } from 'next/navigation';

import { useNotifications } from '@/components/alerts/notification-bell';
import { ADMIN_NAV, PRIMARY_NAV, SECONDARY_NAV, isActive, type NavItem } from '@/lib/nav';
import { Brand } from './brand';
import { SideLink } from './nav-link';

function Group({
  label,
  items,
  unread,
  onNavigate,
}: {
  label?: string;
  items: NavItem[];
  unread: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <div>
      {label && <p className="text-muted px-3 pb-1 text-xs font-semibold">{label}</p>}
      <ul className="space-y-0.5">
        {items.map((item) => (
          <li key={item.href}>
            <SideLink
              item={item}
              active={isActive(pathname, item)}
              unread={unread}
              onNavigate={onNavigate}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** All signed-in destinations. Used as the desktop sidebar and inside the mobile drawer. */
export function NavGroups({ admin, onNavigate }: { admin: boolean; onNavigate?: () => void }) {
  const unread = useNotifications().data?.unread ?? 0;
  return (
    <div className="space-y-5">
      <Group items={PRIMARY_NAV} unread={unread} onNavigate={onNavigate} />
      <Group label="Account" items={SECONDARY_NAV} unread={unread} onNavigate={onNavigate} />
      {admin && <Group label="Admin" items={ADMIN_NAV} unread={unread} onNavigate={onNavigate} />}
    </div>
  );
}

export function Sidebar({ admin }: { admin: boolean }) {
  return (
    <aside className="border-line bg-surface sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r lg:flex">
      <div className="px-5 py-4">
        <Brand />
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-4">
        <NavGroups admin={admin} />
      </nav>
      <p className="border-line text-muted border-t px-5 py-3 text-xs">
        Analysis only. DegenGuard never trades or holds funds.
      </p>
    </aside>
  );
}
