import type { FeedScore, FeedSource } from '@degenguard/database';
import { screenerQuerySchema } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { buildFeed, tradeOffLabel, volumeGrowth } from './feed.js';

const NOW = new Date('2026-12-09T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

const score = (value: number | null, flags: string[] = []): FeedScore => ({
  value,
  label: `label ${String(value)}`,
  flags,
  asOf: hoursAgo(0.5),
});

function source(
  mint: string,
  over: Partial<FeedSource> & {
    entry?: number | null;
    safety?: number | null;
    flags?: string[];
  } = {},
): FeedSource {
  const { entry = 70, safety = 70, flags = [], ...rest } = over;
  return {
    mint,
    symbol: mint.toUpperCase(),
    name: mint,
    publishedAt: hoursAgo(5),
    scores: {
      entry: score(entry, flags),
      safety: score(safety),
      exitability: score(80),
    },
    liquidityUsd: '100000',
    volume24hUsd: '200000',
    volume6hUsd: '50000',
    poolCreatedAt: hoursAgo(100),
    liquidityChange6hPct: 5,
    liquidityDrawdown6hPct: 3,
    onLaunchpad: false,
    observedAt: hoursAgo(0.5),
    ...rest,
  };
}

const query = (input: Record<string, unknown> = {}) => screenerQuerySchema.parse(input);
const mints = (sources: FeedSource[], input: Record<string, unknown> = {}) =>
  buildFeed(sources, query(input), NOW).data.map((row) => row.mint);

describe('tradeOffLabel', () => {
  it('labels a strong Entry with a weak Safety, and nothing else', () => {
    expect(tradeOffLabel(71, 58)).toBe('Strong momentum · Caution');
    expect(tradeOffLabel(65, 44)).toBe('Strong momentum · High risk');
    expect(tradeOffLabel(65, 45)).toBe('Strong momentum · Caution');
    expect(tradeOffLabel(65, 65)).toBeNull();
    expect(tradeOffLabel(64, 10)).toBeNull();
  });

  it('gives no label when either score is missing', () => {
    expect(tradeOffLabel(null, 10)).toBeNull();
    expect(tradeOffLabel(90, null)).toBeNull();
  });
});

describe('volumeGrowth', () => {
  it('compares the last 6 hours with the 24 hour average', () => {
    expect(volumeGrowth('60000', '240000')).toBeCloseTo(0, 10);
    expect(volumeGrowth('120000', '240000')).toBeCloseTo(1, 10);
  });

  it('is null when a volume is missing or the day had none', () => {
    expect(volumeGrowth(null, '100')).toBeNull();
    expect(volumeGrowth('100', null)).toBeNull();
    expect(volumeGrowth('100', '0')).toBeNull();
  });
});

describe('critical risks', () => {
  const sources = [
    source('ok'),
    source('bad', { flags: ['HONEYPOT'] }),
    source('warn', { flags: ['NEW_POOL'] }),
  ];

  it('hides tokens with a critical flag by default', () => {
    expect(mints(sources)).toEqual(['ok', 'warn']);
  });

  it('shows them, marked critical, when the reader turns the filter off', () => {
    const response = buildFeed(sources, query({ hideCritical: 'false' }), NOW);
    const bad = response.data.find((row) => row.mint === 'bad');
    expect(bad).toMatchObject({
      critical: true,
      topFlag: { code: 'HONEYPOT', severity: 'critical' },
    });
    expect(response.data.find((row) => row.mint === 'ok')?.critical).toBe(false);
  });

  it('reports the most severe flag as the top flag', () => {
    const row = buildFeed([source('x', { flags: ['NEW_POOL', 'PRICE_COLLAPSE'] })], query(), NOW)
      .data[0];
    expect(row?.topFlag).toMatchObject({ code: 'PRICE_COLLAPSE', severity: 'high' });
    expect(row?.topFlag?.message).toContain('fallen');
  });
});

describe('trade-off tokens', () => {
  const sources = [
    source('risky', { entry: 95, safety: 30 }),
    source('cautious', { entry: 90, safety: 55 }),
    source('solid', { entry: 70, safety: 80 }),
    source('plain', { entry: 66, safety: 66 }),
  ];

  it('are labelled and never ranked above a token without a trade-off in the Momentum tab', () => {
    const response = buildFeed(sources, query({ tab: 'momentum' }), NOW);
    // Trade-off tokens come last, and keep Entry order among themselves.
    expect(response.data.map((r) => r.mint)).toEqual(['solid', 'plain', 'risky', 'cautious']);
    expect(response.data.find((r) => r.mint === 'risky')).toMatchObject({
      tradeOff: 'Strong momentum · High risk',
      topPick: false,
    });
    expect(response.data[0]?.topPick).toBe(true);
  });

  it('does not rank a weak-Safety token first even with the highest Entry in the feed', () => {
    expect(mints(sources)[0]).toBe('solid');
  });

  it('keeps an explicit sort the reader chose', () => {
    expect(mints(sources, { sort: 'safety' })).toEqual(['solid', 'plain', 'cautious', 'risky']);
    expect(mints(sources, { sort: 'liquidity' })).toHaveLength(4);
  });
});

describe('tabs', () => {
  it('emerging: pool under 72 hours old', () => {
    const list = [
      source('new', { poolCreatedAt: hoursAgo(71) }),
      source('old', { poolCreatedAt: hoursAgo(72) }),
      source('unknown', { poolCreatedAt: null }),
    ];
    expect(mints(list, { tab: 'emerging' })).toEqual(['new']);
  });

  it('momentum: Entry of 65 or more', () => {
    const list = [
      source('a', { entry: 65 }),
      source('b', { entry: 64 }),
      source('c', { entry: null }),
    ];
    expect(mints(list, { tab: 'momentum' })).toEqual(['a']);
  });

  it('liquidity growth: up 20 % or more in 6 hours, not when unknown', () => {
    const list = [
      source('up', { liquidityChange6hPct: 20 }),
      source('flat', { liquidityChange6hPct: 19.9 }),
      source('none', { liquidityChange6hPct: null }),
    ];
    expect(mints(list, { tab: 'liquidity_growth' })).toEqual(['up']);
  });

  it('established: pool over 30 days old with more than $1M of liquidity', () => {
    const list = [
      source('est', { poolCreatedAt: hoursAgo(721), liquidityUsd: '1000001' }),
      source('thin', { poolCreatedAt: hoursAgo(721), liquidityUsd: '1000000' }),
      source('young', { poolCreatedAt: hoursAgo(719), liquidityUsd: '5000000' }),
    ];
    expect(mints(list, { tab: 'established' })).toEqual(['est']);
  });
});

describe('sorts', () => {
  const list = [
    source('a', {
      entry: 60,
      safety: 90,
      liquidityUsd: '300',
      volume6hUsd: '10',
      volume24hUsd: '240',
      publishedAt: hoursAgo(9),
    }),
    source('b', {
      entry: 80,
      safety: 70,
      liquidityUsd: '900',
      volume6hUsd: '90',
      volume24hUsd: '240',
      publishedAt: hoursAgo(1),
    }),
    source('c', {
      entry: 70,
      safety: 80,
      liquidityUsd: '600',
      volume6hUsd: '30',
      volume24hUsd: '240',
      publishedAt: hoursAgo(5),
    }),
  ];

  it.each([
    ['entry', ['b', 'c', 'a']],
    ['safety', ['a', 'c', 'b']],
    ['liquidity', ['b', 'c', 'a']],
    ['volume_growth', ['b', 'c', 'a']],
    ['recent', ['b', 'c', 'a']],
  ])('sorts by %s, highest first', (sort, expected) => {
    expect(mints(list, { sort })).toEqual(expected);
  });

  it('puts a missing value last and breaks ties by address', () => {
    const tied = [
      source('z', { entry: 70 }),
      source('m', { entry: null }),
      source('a', { entry: 70 }),
    ];
    expect(mints(tied)).toEqual(['a', 'z', 'm']);
  });
});

describe('filters', () => {
  it('applies the feed minimums, and a missing figure never passes', () => {
    const list = [
      source('rich', { liquidityUsd: '500000', volume24hUsd: '900000', entry: 80, safety: 80 }),
      source('poor', { liquidityUsd: '1000', volume24hUsd: '1000', entry: 20, safety: 20 }),
      source('blank', { liquidityUsd: null, volume24hUsd: null, entry: null, safety: null }),
    ];
    expect(mints(list, { minLiquidityUsd: 10000 })).toEqual(['rich']);
    expect(mints(list, { minVolume24hUsd: 10000 })).toEqual(['rich']);
    expect(mints(list, { minEntry: 50 })).toEqual(['rich']);
    expect(mints(list, { minSafety: 50 })).toEqual(['rich']);
    expect(mints(list)).toEqual(['rich', 'poor', 'blank']);
  });

  it('applies the screener filters together', () => {
    const list = [
      source('good', {
        poolCreatedAt: hoursAgo(50),
        liquidityDrawdown6hPct: 5,
        volume6hUsd: '80',
        volume24hUsd: '240',
        onLaunchpad: false,
      }),
      source('young', {
        poolCreatedAt: hoursAgo(5),
        liquidityDrawdown6hPct: 5,
        volume6hUsd: '80',
        volume24hUsd: '240',
      }),
      source('drawn', {
        poolCreatedAt: hoursAgo(50),
        liquidityDrawdown6hPct: 40,
        volume6hUsd: '80',
        volume24hUsd: '240',
      }),
      source('falling', {
        poolCreatedAt: hoursAgo(50),
        liquidityDrawdown6hPct: 5,
        volume6hUsd: '20',
        volume24hUsd: '240',
      }),
      source('curve', {
        poolCreatedAt: hoursAgo(50),
        liquidityDrawdown6hPct: 5,
        volume6hUsd: '80',
        volume24hUsd: '240',
        onLaunchpad: true,
      }),
    ];
    const strict = {
      poolAgeMinH: 24,
      poolAgeMaxH: 100,
      maxLiqDrawdown6hPct: 10,
      volumeTrend: 'positive',
      launchpad: 'exclude',
    };
    expect(mints(list, strict)).toEqual(['good']);
    expect(mints(list, { launchpad: 'only' })).toEqual(['curve']);
    expect(mints(list, { launchpad: 'include' })).toHaveLength(5);
  });

  it('does not pass an unknown drawdown or volume trend when asked for one', () => {
    const list = [source('u', { liquidityDrawdown6hPct: null, volume6hUsd: null })];
    expect(mints(list, { maxLiqDrawdown6hPct: 50 })).toEqual([]);
    expect(mints(list, { volumeTrend: 'positive' })).toEqual([]);
  });
});

describe('pagination', () => {
  const list = ['a', 'b', 'c', 'd', 'e'].map((m, i) => source(m, { entry: 90 - i }));

  it('pages with a cursor and reports whether there is more', () => {
    const first = buildFeed(list, query({ limit: '2' }), NOW);
    expect(first.data.map((r) => r.mint)).toEqual(['a', 'b']);
    expect(first.meta).toMatchObject({ hasMore: true, updatedEvery: '10 min' });
    const second = buildFeed(list, query({ limit: '2', cursor: first.meta.nextCursor }), NOW);
    expect(second.data.map((r) => r.mint)).toEqual(['c', 'd']);
    const third = buildFeed(list, query({ limit: '2', cursor: second.meta.nextCursor }), NOW);
    expect(third.data.map((r) => r.mint)).toEqual(['e']);
    expect(third.meta).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it('continues after the same row even when the list changed between pages', () => {
    const first = buildFeed(list, query({ limit: '2' }), NOW);
    const without = list.filter((s) => s.mint !== 'a');
    const next = buildFeed(without, query({ limit: '2', cursor: first.meta.nextCursor }), NOW);
    expect(next.data.map((r) => r.mint)).toEqual(['c', 'd']);
  });

  it('ignores a cursor that is not ours and starts from the top', () => {
    expect(buildFeed(list, query({ limit: '2', cursor: 'not-a-cursor' }), NOW).data[0]?.mint).toBe(
      'a',
    );
  });

  it('returns an empty page and no cursor when nothing matches', () => {
    const response = buildFeed([], query(), NOW);
    expect(response).toEqual({
      data: [],
      meta: { nextCursor: null, hasMore: false, updatedEvery: '10 min' },
    });
  });
});

describe('rows', () => {
  it('shows the pool age, labels, as-of and keeps a missing score null', () => {
    const row = buildFeed(
      [source('r', { entry: null, poolCreatedAt: hoursAgo(30.04) })],
      query(),
      NOW,
    ).data[0];
    expect(row).toMatchObject({
      poolAgeHours: 30,
      scores: { entry: null, safety: 70, exitability: 80 },
    });
    // The stored label is passed through even when the score has no value.
    expect(row?.labels.entry).toBe('label null');
    expect(row?.asOf).toBe(hoursAgo(0.5).toISOString());
  });
});
