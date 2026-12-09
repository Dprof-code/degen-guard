'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';

import { getNotifications } from '@/lib/alerts-api';

export const NOTIFICATIONS_KEY = ['notifications'] as const;
/** How often the page asks for new alerts. Shown to people, so keep it in one place. */
export const NOTIFICATION_POLL_MS = 15_000;

/** Polls while the tab is visible (react-query pauses intervals in a hidden tab). */
export const useNotifications = (enabled = true) =>
  useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: getNotifications,
    enabled,
    refetchInterval: NOTIFICATION_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

/** The "Alerts" link in the header with the number of unread alerts. Only for signed-in users. */
export function NotificationBell() {
  const { data } = useNotifications();
  const unread = data?.unread ?? 0;
  return (
    <Link href="/alerts" className="text-accent inline-flex items-center gap-1.5 underline">
      Alerts
      {unread > 0 && (
        <span
          className="bg-critical inline-flex min-w-6 items-center justify-center rounded-full px-1.5 text-sm font-bold text-white no-underline"
          aria-label={`${String(unread)} unread`}
        >
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}
