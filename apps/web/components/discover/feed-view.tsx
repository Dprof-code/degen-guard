'use client';

import { FeedSort, FeedTab } from '@degenguard/validation';
import { useInfiniteQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { DEFAULT_CONTROLS, getFeedPage, type DiscoveryControls } from '@/lib/discovery-api';
import { ERROR_COPY } from '@/lib/errors';
import { FeedRowItem } from './feed-row';

const TAB_COPY: Record<FeedTab, { name: string; hint: string }> = {
  all: { name: 'All', hint: 'Every token we have checked.' },
  emerging: { name: 'Emerging', hint: 'Trading pool under 72 hours old.' },
  momentum: { name: 'Momentum', hint: 'Entry score of 65 or more.' },
  liquidity_growth: { name: 'Liquidity growth', hint: 'Liquidity up 20 % or more in 6 hours.' },
  established: {
    name: 'Established',
    hint: 'Pool over 30 days old with more than $1M of liquidity.',
  },
};

const SORT_COPY: Record<FeedSort, string> = {
  entry: 'Entry score',
  safety: 'Safety score',
  liquidity: 'Liquidity',
  volume_growth: 'Volume growth',
  recent: 'Recently found',
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm">{label}</span>
      {children}
    </label>
  );
}

const failure = (error: unknown) =>
  error instanceof ApiError ? error.message : ERROR_COPY.ERR_INTERNAL;

/** The feed and the screener are one list; the screener shows more filters (PRD §7.3). */
export function FeedView({ kind }: { kind: 'feed' | 'screener' }) {
  const [controls, setControls] = useState<DiscoveryControls>(DEFAULT_CONTROLS);
  const set = <K extends keyof DiscoveryControls>(key: K, value: DiscoveryControls[K]) => {
    setControls((current) => ({ ...current, [key]: value }));
  };
  const text = (key: keyof DiscoveryControls) => ({
    value: String(controls[key]),
    inputMode: 'decimal' as const,
    onChange: (event: { target: { value: string } }) => {
      set(key, event.target.value as never);
    },
  });

  const query = useInfiniteQuery({
    queryKey: ['discovery', kind, controls],
    queryFn: ({ pageParam }) => getFeedPage(kind, controls, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
    refetchInterval: 60_000,
  });
  const rows = query.data?.pages.flatMap((page) => page.data) ?? [];
  const updatedEvery = query.data?.pages[0]?.meta.updatedEvery;

  return (
    <div className="mt-4">
      <div role="tablist" aria-label="Groups" className="flex flex-wrap gap-2">
        {FeedTab.map((tab) => (
          <button
            key={tab}
            role="tab"
            type="button"
            aria-selected={controls.tab === tab}
            title={TAB_COPY[tab].hint}
            onClick={() => {
              set('tab', tab);
            }}
            className={cn(
              'border-line relative min-h-11 rounded-lg border px-3 font-semibold transition-colors',
              controls.tab === tab
                ? 'border-brand text-white'
                : 'bg-surface hover:border-line-strong',
            )}
          >
            {controls.tab === tab && (
              <motion.span
                layoutId="feed-tab"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="bg-brand absolute inset-0 rounded-[0.45rem]"
              />
            )}
            <span className="relative"> {TAB_COPY[tab].name}</span>
          </button>
        ))}
      </div>
      <p className="text-muted mt-2">{TAB_COPY[controls.tab].hint}</p>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Sort by">
          <select
            className="border-line bg-surface min-h-11 w-full rounded-lg border px-3"
            value={controls.sort}
            onChange={(event) => {
              set('sort', event.target.value as FeedSort);
            }}
          >
            {FeedSort.map((sort) => (
              <option key={sort} value={sort}>
                {SORT_COPY[sort]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Least liquidity ($)">
          <Input {...text('minLiquidityUsd')} />
        </Field>
        <Field label="Least 24 h volume ($)">
          <Input {...text('minVolume24hUsd')} />
        </Field>
        <Field label="Least Entry score">
          <Input {...text('minEntry')} />
        </Field>
        <Field label="Least Safety score">
          <Input {...text('minSafety')} />
        </Field>
        {kind === 'screener' && (
          <>
            <Field label="Pool age at least (hours)">
              <Input {...text('poolAgeMinH')} />
            </Field>
            <Field label="Pool age at most (hours)">
              <Input {...text('poolAgeMaxH')} />
            </Field>
            <Field label="Liquidity fall in 6 h, at most (%)">
              <Input {...text('maxLiqDrawdown6hPct')} />
            </Field>
            <Field label="Volume trend">
              <select
                className="border-line bg-surface min-h-11 w-full rounded-lg border px-3"
                value={controls.volumeTrend}
                onChange={(event) => {
                  set('volumeTrend', event.target.value === 'positive' ? 'positive' : '');
                }}
              >
                <option value="">Any</option>
                <option value="positive">Rising</option>
              </select>
            </Field>
            <Field label="Launchpad tokens">
              <select
                className="border-line bg-surface min-h-11 w-full rounded-lg border px-3"
                value={controls.launchpad}
                onChange={(event) => {
                  const value = event.target.value;
                  set('launchpad', value === 'exclude' || value === 'only' ? value : 'include');
                }}
              >
                <option value="include">Include</option>
                <option value="exclude">Leave out</option>
                <option value="only">Only these</option>
              </select>
            </Field>
          </>
        )}
      </div>

      <label className="mt-4 flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          className="size-5"
          checked={controls.hideCritical}
          onChange={(event) => {
            set('hideCritical', event.target.checked);
          }}
        />
        <span>Hide tokens with a critical risk</span>
      </label>
      {!controls.hideCritical && (
        <p role="status" className="text-critical-fg mt-1 font-semibold">
          Tokens with a critical risk are shown below, marked in red.
        </p>
      )}

      {query.isPending && <p className="text-muted mt-6">Loading tokens…</p>}
      {query.isError && (
        <p role="alert" className="text-critical-fg mt-6 font-semibold">
          {failure(query.error)}
        </p>
      )}
      {query.isSuccess && rows.length === 0 && (
        <div className="border-line mt-6 rounded-lg border p-4">
          <p className="font-semibold">No tokens match.</p>
          <p className="text-muted">
            Loosen a filter, pick another group, or check back soon: new tokens are added as they
            are found.
          </p>
        </div>
      )}
      <ul className="mt-6 space-y-4">
        {rows.map((row) => (
          <FeedRowItem key={row.mint} row={row} />
        ))}
      </ul>
      {query.hasNextPage && (
        <Button
          variant="quiet"
          className="mt-4"
          disabled={query.isFetchingNextPage}
          onClick={() => {
            void query.fetchNextPage();
          }}
        >
          {query.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      )}
      {updatedEvery && (
        <p className="text-muted mt-4 text-sm">
          The list is refreshed about every {updatedEvery}. Scores are indicators, not advice.
        </p>
      )}
    </div>
  );
}
