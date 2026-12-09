'use client';

import { useQuery } from '@tanstack/react-query';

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
