import type { IconName } from '@/components/ui/icon';

export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  /** Match only this exact path (the overview), not everything below it. */
  exact?: boolean;
  /** Show the unread-alert count next to the label. */
  unread?: boolean;
};

/** Signed-in primary destinations, in the order people use them. */
export const PRIMARY_NAV: NavItem[] = [
  { href: '/', label: 'Overview', icon: 'home', exact: true },
  { href: '/discover', label: 'Discover', icon: 'compass' },
  { href: '/screener', label: 'Screener', icon: 'filter' },
  { href: '/watchlist', label: 'Watchlist', icon: 'star' },
  { href: '/positions', label: 'Positions', icon: 'layers' },
  { href: '/alerts', label: 'Alerts', icon: 'bell', unread: true },
];

export const SECONDARY_NAV: NavItem[] = [
  { href: '/wallet', label: 'Wallet', icon: 'wallet' },
  { href: '/glossary', label: 'Learn', icon: 'book' },
  { href: '/settings', label: 'Settings', icon: 'settings' },
];

export const ADMIN_NAV: NavItem[] = [
  { href: '/admin/status', label: 'Status', icon: 'server' },
  { href: '/admin/replay', label: 'Replay', icon: 'play' },
];

/** The four destinations on the mobile bottom bar; everything else is under "More". */
export const BOTTOM_NAV: NavItem[] = [
  PRIMARY_NAV[0] as NavItem,
  PRIMARY_NAV[1] as NavItem,
  PRIMARY_NAV[3] as NavItem,
  PRIMARY_NAV[5] as NavItem,
];

/** Guest header links. */
export const PUBLIC_NAV: { href: string; label: string }[] = [
  { href: '/discover', label: 'Discover' },
  { href: '/screener', label: 'Screener' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/glossary', label: 'Glossary' },
];

export function isActive(pathname: string, item: { href: string; exact?: boolean }) {
  if (item.exact === true) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
