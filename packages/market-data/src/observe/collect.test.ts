import { describe, expect, it, vi } from 'vitest';

import type { CoinGeckoClient } from '../coingecko/client.js';
import { collectObservations, sellAmount, type Providers } from './collect.js';
import { MINT, RECORDED_AT, recordedSources } from './recorded.test-support.js';

const sources = recordedSources();
const ok =
  <T>(data: T) =>
  () =>
    Promise.resolve({ ok: true as const, data, observedAt: RECORDED_AT });
const failed = (reason: 'not_found' | 'timeout') => () =>
  Promise.resolve({ ok: false as const, reason });

function providers(overrides: Record<string, unknown> = {}) {
  const coinGecko = {
    tokenPools: ok({ data: sources.pools.data }),
    token: ok(sources.token?.data),
    tokenInfo: ok(sources.info?.data),
    pool: ok({ data: sources.pool?.data }),
    candles5m: ok(sources.candles?.data),
    trades: ok(sources.trades?.data),
    topHolders: ok(sources.topHolders?.data),
    holdersChart: failed('timeout'),
    ...overrides,
  } as unknown as CoinGeckoClient;
  const sellQuote = vi.fn(() => Promise.resolve(sources.exit.quote));
  const all: Providers = { coinGecko, solana: null, jupiter: { sellQuote } };
  return { all, sellQuote };
}

const request = { mint: MINT, positionSizeUsd: '500', liquidityHistory: [] };
const collect = (all: Providers) => collectObservations(all, request, () => RECORDED_AT);

describe('collectObservations', () => {
  it('keeps going when one source fails and lists the ones that answered', async () => {
    const { all, sellQuote } = providers();

    const result = await collect(all);

    if (result.outcome !== 'ok') throw new Error(result.outcome);
    expect(result.set.holderCountSeries).toMatchObject({ value: null, status: 'missing' });
    expect(result.used.map((source) => source.endpoint)).not.toContain('holders_chart');
    expect(result.used.map((source) => source.endpoint)).toContain('token_info');
    expect(sellQuote).toHaveBeenCalledWith(MINT, expect.any(String), expect.any(BigInt));
  });

  it.each([
    ['an unknown token', failed('not_found'), 'not_supported'],
    ['a token without pools', ok({ data: [] }), 'not_supported'],
    ['a provider outage', failed('timeout'), 'unavailable'],
  ])('stops early for %s', async (_name, tokenPools, outcome) => {
    const tokenInfo = vi.fn();
    const { all } = providers({ tokenPools, tokenInfo });

    expect(await collect(all)).toEqual({ outcome });
    expect(tokenInfo).not.toHaveBeenCalled();
  });
});

describe('sellAmount', () => {
  it('converts a USD size into base units', () => {
    expect(sellAmount('500', '0.2', 6)).toBe(2_500_000_000n);
  });

  it.each([
    [null, 6],
    ['0', 6],
    ['0.2', null],
  ])('gives nothing for price %s and decimals %s', (price, decimals) => {
    expect(sellAmount('500', price, decimals)).toBeNull();
  });
});
