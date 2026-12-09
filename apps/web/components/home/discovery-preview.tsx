'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';

import { AsOf } from '@/components/as-of';
import { Icon } from '@/components/ui/icon';
import { Panel } from '@/components/ui/panel';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { DEFAULT_CONTROLS, getFeedPage } from '@/lib/discovery-api';
import { TokenRow } from './token-row';

const SHOWN = 4;

/**
 * The top of the real discovery feed, nothing else. If the feed is empty or fails, the
 * panel says so; it never fills the space with sample tokens.
 */
export function DiscoveryPreview({ title = 'Found and checked recently' }: { title?: string }) {
  const feed = useQuery({
    queryKey: ['feed-preview'],
    queryFn: () => getFeedPage('feed', DEFAULT_CONTROLS),
    staleTime: 60_000,
  });
  const rows = feed.data?.data.slice(0, SHOWN) ?? [];
  const latest = rows.map((row) => row.asOf).find((at): at is string => at !== null);

  return (
    <section aria-labelledby="preview" className="py-6">
      <div className="flex flex-wrap items-end justify-between gap-2 pb-3">
        <div>
          <h2 id="preview" className="text-2xl font-bold sm:text-3xl">
            {title}
          </h2>
          <p className="text-muted mt-1 text-sm">
            Straight from Discover.{' '}
            {feed.data ? `Feed updates ${feed.data.meta.updatedEvery}.` : ''}
          </p>
        </div>
        <Link
          href="/discover"
          className="text-accent inline-flex items-center gap-1 text-sm font-semibold"
        >
          Open Discover <Icon name="chevron" />
        </Link>
      </div>
      <Panel aria-busy={feed.isPending} className="overflow-hidden">
        {feed.isPending && (
          <div role="status" className="space-y-px p-1">
            <span className="sr-only">Loading discovery feed</span>
            {Array.from({ length: SHOWN }, (_, i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        )}
        {feed.isError && (
          <ErrorState
            title="The discovery feed could not be loaded"
            onRetry={() => void feed.refetch()}
            className="m-3"
          >
            You can still paste a token address above.
          </ErrorState>
        )}
        {feed.isSuccess && rows.length === 0 && (
          <EmptyState icon="compass" title="No tokens in the feed yet" className="m-3">
            Tokens appear here once DegenGuard has found and checked them. Paste an address to check
            one now.
          </EmptyState>
        )}
        {rows.length > 0 && (
          <ul className="divide-line divide-y">
            {rows.map((row) => (
              <TokenRow key={row.mint} row={row} />
            ))}
          </ul>
        )}
      </Panel>
      {latest && (
        <p className="text-muted mt-2 text-xs">
          Newest check in this list: <AsOf at={latest} />
        </p>
      )}
    </section>
  );
}
