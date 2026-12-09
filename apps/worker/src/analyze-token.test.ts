import type { Providers } from '@degenguard/market-data';
import { analysisKeys } from '@degenguard/shared';
import { analysisOutcomeSchema } from '@degenguard/validation';
import { describe, expect, it, vi } from 'vitest';

import { analyzeToken, type AnalyzeDeps } from './analyze-token.js';

const MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const SOL = 'So11111111111111111111111111111111111111112';
const job = { mint: MINT, positionSizeUsd: '500' };

const pool = {
  attributes: {
    address: 'pool',
    reserve_in_usd: '1000',
    base_token_price_usd: '0.2',
    pool_created_at: '2025-01-01T00:00:00Z',
    price_change_percentage: null,
    volume_usd: null,
    transactions: null,
    fdv_usd: null,
  },
  relationships: {
    base_token: { data: { id: `solana_${MINT}` } },
    quote_token: { data: { id: `solana_${SOL}` } },
  },
};

const failed = () => Promise.resolve({ ok: false, reason: 'timeout' });

// Only the pool list answers; everything else is down.
const providers = (pools: unknown[] = [pool]) =>
  ({
    solana: null,
    exitQuotes: null,
    coinGecko: {
      tokenPools: () =>
        Promise.resolve({ ok: true, data: { data: pools }, observedAt: new Date() }),
      token: failed,
      tokenInfo: failed,
      pool: failed,
      candles5m: failed,
      trades: failed,
      topHolders: failed,
      holdersChart: failed,
    },
  }) as unknown as Providers;

function setup(overrides: Partial<AnalyzeDeps> = {}) {
  const stored = new Map<string, { value: string; ttl: number }>();
  const deps: AnalyzeDeps = {
    providers: providers(),
    budgetExhausted: () => Promise.resolve(false),
    readHistory: () => Promise.resolve([]),
    readThesis: () => Promise.resolve(null),
    persist: vi.fn(() => Promise.resolve()),
    store: (key, value, ttl) => Promise.resolve(stored.set(key, { value, ttl })),
    remove: (key) => Promise.resolve(stored.delete(key)),
    ...overrides,
  };
  return { deps, stored };
}

describe('analyze-token', () => {
  it('persists and publishes a result that lists what is missing', async () => {
    const { deps, stored } = setup();

    const result = await analyzeToken(deps, job);

    expect(analysisOutcomeSchema.parse(result)).toEqual(result);
    if (result.outcome !== 'ok') throw new Error(result.outcome);
    expect(deps.persist).toHaveBeenCalledOnce();
    expect(result.analysis.market).toMatchObject({ priceUsd: '0.2', fdvUsd: null });
    // With no quote to be had, the sale is estimated from the pool and says so.
    expect(result.analysis.exit).toMatchObject({ method: 'amm_estimate', positionSizeUsd: '500' });
    expect(result.analysis.scores.exitability.method).toBe('amm_estimate');
    expect(result.analysis.missing).toContainEqual({
      key: 'holderCount',
      reason: 'Provider unavailable',
    });
    expect(result.analysis.sources.map((source) => source.endpoint)).toEqual(['token_pools']);
    expect(stored.get(analysisKeys.result(MINT, '500'))?.ttl).toBe(60);
    expect(stored.has(analysisKeys.latest(MINT))).toBe(true);
  });

  it.each([
    ['no pool', { providers: providers([]) }, 'not_supported', 60],
    ['live data off', { providers: null }, 'unavailable', 10],
    ['budget used up', { budgetExhausted: () => Promise.resolve(true) }, 'budget_exhausted', 10],
  ])('publishes the outcome for %s without persisting', async (_name, overrides, outcome, ttl) => {
    const { deps, stored } = setup(overrides);

    expect(await analyzeToken(deps, job)).toEqual({ outcome });
    expect(deps.persist).not.toHaveBeenCalled();
    expect(stored.get(analysisKeys.result(MINT, '500'))?.ttl).toBe(ttl);
    expect(stored.has(analysisKeys.latest(MINT))).toBe(false);
  });

  it('rejects job data it does not understand', async () => {
    await expect(analyzeToken(setup().deps, { mint: MINT })).rejects.toThrow();
  });
});
