'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';

import { useNotifications } from '@/components/alerts/notification-bell';
import { PasteAddressBox } from '@/components/paste-address-box';
import { PnlText, POSITIONS_KEY, nameOf } from '@/components/positions/positions-view';
import { SeverityBadge } from '@/components/severity-badge';
import { TokenAvatar } from '@/components/token/token-avatar';
import { Icon } from '@/components/ui/icon';
import { Panel, PageHeader, PanelHeader } from '@/components/ui/panel';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { WATCHLISTS_KEY } from '@/components/watch/watch-button';
import { formatUsd, relativeTime, shortAddress } from '@/lib/format';
import { getPositions } from '@/lib/positions-api';
import { readRecent, type RecentToken } from '@/lib/recent';
import { getWatchlists } from '@/lib/watch-api';
import { DiscoveryPreview } from './discovery-preview';

const SHOWN = 4;

function SummaryPanel({
  id,
  title,
  href,
  linkLabel,
  children,
}: {
  id: string;
  title: string;
  href: string;
  linkLabel: string;
  children: ReactNode;
}) {
  return (
    <Panel aria-labelledby={id} className="flex flex-col pb-4">
      <PanelHeader
        id={id}
        title={title}
        aside={
          <Link
            href={href}
            className="text-accent inline-flex items-center gap-0.5 text-sm font-semibold"
          >
            {linkLabel} <Icon name="chevron" />
          </Link>
        }
      />
      <div className="mt-3 flex-1 px-4 sm:px-5">{children}</div>
    </Panel>
  );
}

function Loading() {
  return (
    <div role="status" className="space-y-2">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
    </div>
  );
}

function ScorePair({ entry, safety }: { entry: number | null; safety: number | null }) {
  const show = (v: number | null) => (v === null ? '—' : String(v));
  return (
    <span className="text-muted num text-sm">
      Entry <span className="text-ink font-semibold">{show(entry)}</span> · Safety{' '}
      <span className="text-ink font-semibold">{show(safety)}</span>
    </span>
  );
}

function WatchlistSummary() {
  const lists = useQuery({ queryKey: WATCHLISTS_KEY, queryFn: getWatchlists });
  const tokens = (lists.data ?? []).flatMap((list) => list.tokens);
  return (
    <SummaryPanel id="dash-watch" title="Watchlist" href="/watchlist" linkLabel="Open">
      {lists.isPending && <Loading />}
      {lists.isError && (
        <ErrorState onRetry={() => void lists.refetch()}>Your watchlist did not load.</ErrorState>
      )}
      {lists.isSuccess && tokens.length === 0 && (
        <EmptyState icon="star" title="Nothing watched yet">
          Press Watch on a token to be told when its risk changes.
        </EmptyState>
      )}
      {tokens.length > 0 && (
        <ul className="space-y-3">
          {tokens.slice(0, SHOWN).map((token) => (
            <li key={token.mint}>
              <Link href={`/t/${token.mint}`} className="flex items-center gap-3">
                <TokenAvatar
                  mint={token.mint}
                  symbol={token.symbol}
                  imageUrl={token.imageUrl}
                  className="size-8 text-xs"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{nameOf(token)}</span>
                  <ScorePair entry={token.scores.entry} safety={token.scores.safety} />
                </span>
                {token.latestFlag && <SeverityBadge severity={token.latestFlag.severity} />}
              </Link>
            </li>
          ))}
          {tokens.length > SHOWN && (
            <li className="text-muted text-sm">+ {tokens.length - SHOWN} more</li>
          )}
        </ul>
      )}
    </SummaryPanel>
  );
}

function PositionsSummary() {
  const positions = useQuery({ queryKey: POSITIONS_KEY, queryFn: getPositions });
  const open = (positions.data ?? []).filter((p) => p.status === 'OPEN');
  return (
    <SummaryPanel id="dash-pos" title="Positions" href="/positions" linkLabel="Open">
      {positions.isPending && <Loading />}
      {positions.isError && (
        <ErrorState onRetry={() => void positions.refetch()}>
          Your positions did not load.
        </ErrorState>
      )}
      {positions.isSuccess && open.length === 0 && (
        <EmptyState icon="layers" title="No positions added">
          Add what you hold by hand, or read it from a wallet you connect. Either way is optional.
        </EmptyState>
      )}
      {open.length > 0 && (
        <ul className="space-y-3">
          {open.slice(0, SHOWN).map((position) => (
            <li key={position.id}>
              <Link href={`/positions/${position.id}`} className="flex items-center gap-3">
                <TokenAvatar
                  mint={position.mint}
                  symbol={position.symbol}
                  imageUrl={position.imageUrl}
                  className="size-8 text-xs"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{nameOf(position)}</span>
                  <span className="text-sm">
                    <PnlText position={position} />
                  </span>
                </span>
                <span className="num text-sm font-semibold">{formatUsd(position.valueUsd)}</span>
              </Link>
            </li>
          ))}
          {open.length > SHOWN && (
            <li className="text-muted text-sm">+ {open.length - SHOWN} more</li>
          )}
        </ul>
      )}
    </SummaryPanel>
  );
}

function AlertsSummary() {
  const notifications = useNotifications();
  const items = notifications.data?.data ?? [];
  const now = notifications.data ? Date.parse(notifications.data.serverTime) : 0;
  return (
    <SummaryPanel id="dash-alerts" title="Alerts" href="/alerts" linkLabel="Open">
      {notifications.isPending && <Loading />}
      {notifications.isError && (
        <ErrorState onRetry={() => void notifications.refetch()}>Alerts did not load.</ErrorState>
      )}
      {notifications.isSuccess && items.length === 0 && (
        <EmptyState icon="bell" title="No alerts">
          You will see an alert here, and in Telegram if linked, when something you watch gets
          worse.
        </EmptyState>
      )}
      {items.length > 0 && (
        <>
          <p className="text-muted mb-2 text-sm">{notifications.data?.unread ?? 0} unread</p>
          <ul className="space-y-3">
            {items.slice(0, 3).map((n) => (
              <li key={n.id}>
                <Link href={`/alerts/events/${n.event.id}`} className="block">
                  <span className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={n.event.severity} />
                    {n.event.isSimulated && (
                      <span className="text-caution-fg text-xs font-semibold">Simulation</span>
                    )}
                  </span>
                  <span className="mt-1 block font-semibold">{n.event.title}</span>
                  <span className="text-muted text-xs">{relativeTime(n.createdAt, now)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </SummaryPanel>
  );
}

function Recent() {
  // Read after mount: the list lives in this browser only.
  const [items, setItems] = useState<RecentToken[] | null>(null);
  useEffect(() => {
    setItems(readRecent());
  }, []);
  if (items === null || items.length === 0) return null;
  return (
    <section aria-labelledby="recent" className="py-4">
      <h2 id="recent" className="font-display text-lg font-bold">
        Recently checked
        <span className="text-muted ml-2 text-sm font-normal">on this device</span>
      </h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item.mint}>
            <Link
              href={`/t/${item.mint}`}
              className="border-line-strong bg-surface hover:border-accent flex items-center gap-2 rounded-lg border py-1.5 pr-3 pl-1.5"
            >
              <TokenAvatar mint={item.mint} symbol={item.symbol} className="size-7 text-xs" />
              <span className="text-sm font-semibold">
                {item.symbol ? `$${item.symbol}` : shortAddress(item.mint)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Dashboard() {
  return (
    <>
      <PageHeader
        title="Overview"
        description="What you watch, what you hold and anything that needs a look."
      />
      <Panel className="p-4 sm:p-5">
        <h2 className="font-display text-lg font-bold">Check a token</h2>
        <PasteAddressBox />
      </Panel>
      <Recent />
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <WatchlistSummary />
        <PositionsSummary />
        <AlertsSummary />
      </div>
      <DiscoveryPreview title="New in Discover" />
    </>
  );
}
