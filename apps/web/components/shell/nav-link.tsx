import Link from 'next/link';

import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/cn';
import type { NavItem } from '@/lib/nav';

/** Active page gets a filled row and a left rule, plus aria-current, so it is not colour alone. */
export function SideLink({
  item,
  active,
  unread = 0,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  unread?: number;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
      className={cn(
        'relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-[0.95rem] font-medium transition-colors',
        active ? 'bg-raised text-ink' : 'text-muted hover:bg-raised/60 hover:text-ink',
      )}
    >
      {active && (
        <span aria-hidden className="bg-accent absolute inset-y-2 left-0 w-0.5 rounded-full" />
      )}
      <Icon name={item.icon} className={active ? 'text-accent' : undefined} />
      <span className="flex-1">{item.label}</span>
      {item.unread === true && unread > 0 && <UnreadCount count={unread} />}
    </Link>
  );
}

export function UnreadCount({ count }: { count: number }) {
  return (
    <span
      className="bg-critical inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white"
      aria-label={`${String(count)} unread`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}
