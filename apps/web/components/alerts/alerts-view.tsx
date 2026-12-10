'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Tabs } from 'radix-ui';

import { AsOf } from '@/components/as-of';
import { useMe } from '@/components/auth/use-me';
import { SeverityBadge } from '@/components/severity-badge';
import { Button } from '@/components/ui/button';
import { describeAlert } from '@/lib/alert-forms';
import {
  deleteAlert,
  getAlertEvents,
  getAlerts,
  markNotificationsRead,
  setAlertStatus,
  type AlertDefinition,
} from '@/lib/alerts-api';
import { shortAddress } from '@/lib/format';
import { NOTIFICATIONS_KEY, NOTIFICATION_POLL_MS, useNotifications } from './notification-bell';

export const ALERTS_KEY = ['alerts'] as const;
export const EVENTS_KEY = ['alert-events'] as const;

export const EVENT_STATE_WORDS = {
  OPEN: 'New',
  ACKNOWLEDGED: 'Seen',
  RESOLVED: 'No longer true',
  SUPERSEDED: 'Replaced by a newer alert',
  EXPIRED: 'Expired',
} as const;

const STATUS_WORDS = {
  ACTIVE: 'On',
  PAUSED: 'Paused',
  FIRED: 'Fired',
  DELETED: 'Deleted',
} as const;

export function AlertsView() {
  const { data: me, isPending } = useMe();
  const router = useRouter();
  useEffect(() => {
    if (!isPending && me === null) router.replace('/login?next=/alerts');
  }, [isPending, me, router]);

  if (isPending || me === null) return <p className="text-muted mt-6">Loading your alerts…</p>;
  return (
    <Tabs.Root defaultValue="events" className="mt-6">
      <Tabs.List className="border-line flex gap-2 border-b" aria-label="Alerts">
        {(
          [
            ['events', 'Alerts that fired'],
            ['definitions', 'Your alerts'],
          ] as const
        ).map(([value, label]) => (
          <Tabs.Trigger
            key={value}
            value={value}
            className="data-[state=active]:border-accent min-h-11 border-b-2 border-transparent px-3 font-semibold"
          >
            {label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <Tabs.Content value="events" className="pt-4">
        <EventsList />
      </Tabs.Content>
      <Tabs.Content value="definitions" className="pt-4">
        <DefinitionsList />
      </Tabs.Content>
    </Tabs.Root>
  );
}

function EventsList() {
  const queryClient = useQueryClient();
  const events = useInfiniteQuery({
    queryKey: EVENTS_KEY,
    queryFn: ({ pageParam }) => getAlertEvents(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: NOTIFICATION_POLL_MS,
  });
  const notifications = useNotifications();
  const readAll = useMutation({
    mutationFn: () => markNotificationsRead({ all: true }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });

  if (events.isPending) return <p className="text-muted">Loading…</p>;
  if (events.isError) {
    return (
      <p role="alert" className="text-critical-fg font-semibold">
        We could not load your alerts. Refresh to try again.
      </p>
    );
  }
  const rows = events.data.pages.flatMap((page) => page.data);
  if (rows.length === 0) {
    return (
      <p className="max-w-prose">
        Nothing has fired yet. Watch a token or create an alert from its page, and anything that
        happens will show up here. New alerts are checked about every 15 seconds while this page is
        open.
      </p>
    );
  }
  const unread = notifications.data?.unread ?? 0;
  return (
    <div className="space-y-3">
      {unread > 0 && (
        <Button
          variant="quiet"
          disabled={readAll.isPending}
          onClick={() => {
            readAll.mutate();
          }}
        >
          Mark {unread} as read
        </Button>
      )}
      <ul className="space-y-3">
        {rows.map((event) => (
          <li
            key={event.id}
            className="cell border-line bg-surface/70 hover:border-line-strong rounded-xl border transition-colors duration-300 p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={event.severity} />
              <span className="text-muted text-sm">{EVENT_STATE_WORDS[event.state]}</span>
              {event.isSimulated && (
                <span className="border-line rounded-md border px-2 text-sm font-semibold">
                  Simulation
                </span>
              )}
            </div>
            <Link
              href={`/alerts/events/${encodeURIComponent(event.id)}`}
              className="text-accent mt-2 block text-lg font-semibold underline"
            >
              {event.title}
            </Link>
            <p className="mt-1 max-w-prose">{event.plainSummary}</p>
            <p className="mt-2">
              <AsOf at={event.sourceObservedAt ?? event.detectedAt} />
            </p>
          </li>
        ))}
      </ul>
      {events.hasNextPage && (
        <Button
          variant="quiet"
          disabled={events.isFetchingNextPage}
          onClick={() => void events.fetchNextPage()}
        >
          {events.isFetchingNextPage ? 'Loading…' : 'Show older'}
        </Button>
      )}
    </div>
  );
}

function DefinitionsList() {
  const queryClient = useQueryClient();
  const alerts = useQuery({ queryKey: ALERTS_KEY, queryFn: () => getAlerts() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ALERTS_KEY });
  const toggle = useMutation({
    mutationFn: (alert: AlertDefinition) =>
      setAlertStatus(alert.id, alert.status === 'PAUSED' ? 'ACTIVE' : 'PAUSED'),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: deleteAlert, onSuccess: refresh });

  if (alerts.isPending) return <p className="text-muted">Loading…</p>;
  if (alerts.isError) {
    return (
      <p role="alert" className="text-critical-fg font-semibold">
        We could not load your alerts. Refresh to try again.
      </p>
    );
  }
  if (alerts.data.length === 0) {
    return (
      <p className="max-w-prose">
        You have no alerts. Open a token and choose “Create an alert”, or watch a token to get
        warnings about new risks.
      </p>
    );
  }
  const failed = toggle.error ?? remove.error;
  return (
    <div>
      {failed && (
        <p role="alert" className="text-critical-fg mb-3 font-semibold">
          That did not work. Try again.
        </p>
      )}
      <ul className="space-y-3">
        {alerts.data.map((alert) => (
          <li
            key={alert.id}
            className="cell border-line bg-surface/70 hover:border-line-strong rounded-xl border transition-colors duration-300 p-4"
          >
            <p className="font-semibold">
              <Link href={`/t/${alert.mint}`} className="text-accent underline">
                {alert.symbol ? `$${alert.symbol}` : shortAddress(alert.mint)}
              </Link>
              <span className="text-muted ml-2 text-sm font-normal">
                {STATUS_WORDS[alert.status]}
                {alert.status === 'ACTIVE' && !alert.armed ? ' · waiting to reset' : ''}
              </span>
            </p>
            <p className="mt-1">{describeAlert(alert.type, alert.params)}</p>
            <div className="mt-3 flex gap-2">
              <Button
                variant="quiet"
                disabled={toggle.isPending}
                onClick={() => {
                  toggle.mutate(alert);
                }}
              >
                {alert.status === 'PAUSED' ? 'Turn on' : 'Pause'}
              </Button>
              <Button
                variant="quiet"
                disabled={remove.isPending}
                onClick={() => {
                  remove.mutate(alert.id);
                }}
              >
                Delete
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
