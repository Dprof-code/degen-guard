import type { Sources } from '@degenguard/market-data';
import type { GovernorMode, RefreshKind, Tier } from '@degenguard/shared';
import { describe, expect, it, vi } from 'vitest';

import {
  confirmRisk,
  governorAllows,
  poolsToRefresh,
  refreshTier,
  type RefreshDeps,
} from './refresh.js';
import { answer, detailOf, down, mintOf, NOW, providersWith, sourcesFor } from './test-support.js';

const A = mintOf('A');
const B = mintOf('B');

function setup(options: {
  tokens?: Record<string, Sources | null>;
  coinGecko?: Record<string, unknown>;
  mode?: GovernorMode;
  providers?: boolean;
}) {
  const cache = new Map(Object.entries(options.tokens ?? {}));
  const scored: [string, RefreshKind][] = [];
  const analyzed: string[] = [];
  const deps: RefreshDeps = {
    providers: options.providers === false ? null : providersWith(options.coinGecko ?? {}),
    tierTokens: () =>
      Promise.resolve([...cache.keys()].map((mint) => ({ id: `id-${mint}`, mint }))),
    readSources: (mint) => Promise.resolve(cache.get(mint) ?? null),
    writeSources: (mint, sources) => Promise.resolve(cache.set(mint, sources)),
    governorMode: () => Promise.resolve(options.mode ?? 'normal'),
    intervalS: () => Promise.resolve(null),
    enqueueScore: (mint, fresh) => Promise.resolve(scored.push([mint, fresh[0] ?? 'pools'])),
    enqueueAnalyze: (mint) => Promise.resolve(analyzed.push(mint)),
    now: () => NOW,
  };
  return { deps, cache, scored, analyzed };
}

describe('governorAllows', () => {
  const at = (ms: number) => new Date(ms);
  it('never slows tier 1', () => {
    for (const mode of ['normal', 'slow', 'restricted', 'reduced'] as const) {
      expect(governorAllows(mode, 1, 30, NOW)).toBe(true);
    }
  });

  it('pauses tier 3 from restricted and tier 2 when reduced', () => {
    expect(governorAllows('slow', 3, 600, at(0))).toBe(true);
    expect(governorAllows('restricted', 3, 600, at(0))).toBe(false);
    expect(governorAllows('restricted', 2, 120, at(0))).toBe(true);
    expect(governorAllows('reduced', 2, 120, at(0))).toBe(false);
  });

  it('runs every other tick when the interval is doubled', () => {
    const results = [0, 1, 2, 3].map((tick) =>
      governorAllows('restricted', 2, 120, at(tick * 120_000)),
    );
    expect(results).toEqual([true, false, true, false]);
    const slow = [0, 1, 2, 3].map((tick) => governorAllows('slow', 3, 600, at(tick * 600_000)));
    expect(slow).toEqual([true, false, true, false]);
  });
});

describe('poolsToRefresh', () => {
  it('lists the deepest pools of the token, once each', () => {
    const many = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
    expect(poolsToRefresh(A, sourcesFor(A, many))).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });
});

describe('refreshTier: pools', () => {
  it('refreshes every token with one pools/multi call and asks for scores', async () => {
    const poolsMulti = vi.fn((addresses: string[]) =>
      answer({
        data: addresses.map((address) =>
          detailOf(address.startsWith('a') ? A : B, address, '7777'),
        ),
      }),
    );
    const { deps, cache, scored } = setup({
      tokens: { [A]: sourcesFor(A, ['a1', 'a2']), [B]: sourcesFor(B, ['b1']) },
      coinGecko: { poolsMulti },
    });

    const outcome = await refreshTier(deps, { tier: 2, kind: 'pools' });

    expect(outcome).toEqual({ status: 'done', refreshed: 2, failed: 0, needAnalysis: 0 });
    expect(poolsMulti).toHaveBeenCalledTimes(1);
    expect(poolsMulti.mock.calls[0]?.[0]).toEqual(['a1', 'a2', 'b1']);
    const updated = cache.get(A);
    expect(updated?.pools.at).toEqual(NOW);
    expect(updated?.pool?.at).toEqual(NOW);
    expect(updated?.pools.data[0]?.attributes.reserve_in_usd).toBe('7777');
    expect(scored).toEqual([
      [A, 'pools'],
      [B, 'pools'],
    ]);
  });

  it('splits more than 50 pools into several calls', async () => {
    const tokens: Record<string, Sources> = {};
    for (let i = 0; i < 11; i += 1) {
      const mint = mintOf(String.fromCharCode(97 + i));
      tokens[mint] = sourcesFor(
        mint,
        Array.from({ length: 5 }, (_, j) => `p${String(i)}-${String(j)}`),
      );
    }
    const poolsMulti = vi.fn((addresses: string[]) =>
      answer({ data: addresses.map((address) => detailOf(A, address, '1')) }),
    );
    const { deps } = setup({ tokens, coinGecko: { poolsMulti } });
    await refreshTier(deps, { tier: 2, kind: 'pools' });
    expect(poolsMulti.mock.calls.map((call) => call[0].length)).toEqual([50, 5]);
  });

  it('leaves a token alone when one of its pools did not come back', async () => {
    const poolsMulti = (addresses: string[]) =>
      answer({ data: addresses.filter((a) => a !== 'a2').map((a) => detailOf(A, a, '9')) });
    const { deps, cache, scored } = setup({
      tokens: { [A]: sourcesFor(A, ['a1', 'a2']) },
      coinGecko: { poolsMulti },
    });
    const before = cache.get(A)?.pools.at;
    const outcome = await refreshTier(deps, { tier: 2, kind: 'pools' });
    expect(outcome).toMatchObject({ status: 'done', refreshed: 0, failed: 1 });
    expect(cache.get(A)?.pools.at).toBe(before);
    expect(scored).toEqual([]);
  });

  it('survives a failed call', async () => {
    const { deps, scored } = setup({
      tokens: { [A]: sourcesFor(A, ['a1']) },
      coinGecko: { poolsMulti: down },
    });
    expect(await refreshTier(deps, { tier: 2, kind: 'pools' })).toMatchObject({
      refreshed: 0,
      failed: 1,
    });
    expect(scored).toEqual([]);
  });

  it('asks for a full analysis of a token with nothing cached', async () => {
    const poolsMulti = vi.fn((addresses: string[]) =>
      answer({ data: addresses.map((address) => detailOf(A, address, '1')) }),
    );
    const { deps, analyzed } = setup({
      tokens: { [A]: sourcesFor(A, ['a1']), [B]: null },
      coinGecko: { poolsMulti },
    });
    const outcome = await refreshTier(deps, { tier: 2, kind: 'pools' });
    expect(outcome).toMatchObject({ refreshed: 1, needAnalysis: 1 });
    expect(analyzed).toEqual([B]);
    expect(poolsMulti.mock.calls[0]?.[0]).toEqual(['a1']);
  });
});

describe('refreshTier: other kinds', () => {
  it('replaces candles and trades for each token', async () => {
    const candles5m = vi.fn(() => answer({ data: { ohlcv_list: [] } }));
    const trades = vi.fn(() => answer({ data: [] }));
    const { deps, cache, scored } = setup({
      tokens: { [A]: sourcesFor(A, ['a1']) },
      coinGecko: { candles5m, trades },
    });
    await refreshTier(deps, { tier: 1, kind: 'candles' });
    await refreshTier(deps, { tier: 1, kind: 'trades' });
    expect(candles5m).toHaveBeenCalledWith('a1', { limit: 36 });
    expect(trades).toHaveBeenCalledWith('a1');
    expect(cache.get(A)?.candles?.at).toEqual(NOW);
    expect(cache.get(A)?.trades?.at).toEqual(NOW);
    expect(scored).toEqual([
      [A, 'candles'],
      [A, 'trades'],
    ]);
  });

  it('keeps what it had when the provider is down', async () => {
    const { deps, cache, scored } = setup({
      tokens: { [A]: sourcesFor(A, ['a1']) },
      coinGecko: { candles5m: down },
    });
    expect(await refreshTier(deps, { tier: 1, kind: 'candles' })).toMatchObject({ failed: 1 });
    expect(cache.get(A)?.candles).toBeNull();
    expect(scored).toEqual([]);
  });

  it('refreshes token info with the Solana check and holders with their chart', async () => {
    const tokenResponse = vi.fn(() => answer({ data: { attributes: {} } }));
    const tokenInfo = vi.fn(() => answer({ data: { attributes: {} } }));
    const topHolders = vi.fn(() => answer({ data: { attributes: { holders: [] } } }));
    const holdersChart = vi.fn(() => down());
    const { deps, cache } = setup({
      tokens: { [A]: sourcesFor(A, ['a1']) },
      coinGecko: { token: tokenResponse, tokenInfo, topHolders, holdersChart },
    });
    await refreshTier(deps, { tier: 1, kind: 'info' });
    await refreshTier(deps, { tier: 1, kind: 'holders' });
    expect(cache.get(A)?.token?.at).toEqual(NOW);
    expect(cache.get(A)?.info?.at).toEqual(NOW);
    expect(cache.get(A)?.topHolders?.at).toEqual(NOW);
    expect(cache.get(A)?.holdersChart).toBeNull();
  });
});

describe('refreshTier: when it does not run', () => {
  const tier = (value: Tier) => ({ tier: value, kind: 'pools' as const });

  it('does nothing without live providers', async () => {
    const { deps } = setup({ providers: false, tokens: { [A]: sourcesFor(A, ['a1']) } });
    expect(await refreshTier(deps, tier(2))).toEqual({ status: 'skipped', reason: 'no_providers' });
  });

  it('does nothing for an empty tier', async () => {
    const { deps } = setup({});
    expect(await refreshTier(deps, tier(2))).toEqual({ status: 'skipped', reason: 'no_tokens' });
  });

  it('skips tier 3 when the credit budget is nearly used', async () => {
    const poolsMulti = vi.fn();
    const { deps } = setup({
      mode: 'restricted',
      tokens: { [A]: sourcesFor(A, ['a1']) },
      coinGecko: { poolsMulti },
    });
    expect(await refreshTier(deps, tier(3))).toEqual({ status: 'skipped', reason: 'governor' });
    expect(poolsMulti).not.toHaveBeenCalled();
  });
});

describe('confirmRisk', () => {
  it('fetches the pools and security again, then scores with the confirm flag', async () => {
    const poolsMulti = vi.fn((addresses: string[]) =>
      answer({ data: addresses.map((address) => detailOf(A, address, '5000')) }),
    );
    const tokenResponse = vi.fn(() => answer({ data: { attributes: {} } }));
    const tokenInfo = vi.fn(() => answer({ data: { attributes: {} } }));
    const asked: { mint: string; fresh: RefreshKind[]; confirm: boolean | undefined }[] = [];
    const { deps, cache } = setup({
      tokens: { [A]: sourcesFor(A, ['a1']) },
      coinGecko: { poolsMulti, token: tokenResponse, tokenInfo },
    });
    deps.enqueueScore = (mint, fresh, confirm) =>
      Promise.resolve(asked.push({ mint, fresh, confirm }));

    const outcome = await confirmRisk(deps, { mint: A });

    expect(outcome).toEqual({ status: 'done', pools: true, info: true });
    expect(poolsMulti).toHaveBeenCalledWith(['a1']);
    expect(cache.get(A)?.pools.at).toEqual(NOW);
    expect(asked).toEqual([{ mint: A, fresh: ['pools', 'info'], confirm: true }]);
  });

  it('asks for nothing when the provider is down, so the rule is not judged on old data', async () => {
    const asked: string[] = [];
    const { deps } = setup({
      tokens: { [A]: sourcesFor(A, ['a1']) },
      coinGecko: { poolsMulti: down, token: down, tokenInfo: down },
    });
    deps.enqueueScore = (mint) => Promise.resolve(asked.push(mint));
    expect(await confirmRisk(deps, { mint: A })).toEqual({
      status: 'done',
      pools: false,
      info: false,
    });
    expect(asked).toEqual([]);
  });

  it('starts a full analysis for a token with nothing cached', async () => {
    const { deps, analyzed } = setup({ tokens: {}, coinGecko: {} });
    expect(await confirmRisk(deps, { mint: B })).toEqual({
      status: 'skipped',
      reason: 'no_sources',
    });
    expect(analyzed).toEqual([B]);
  });

  it('does nothing without live providers', async () => {
    const { deps } = setup({ providers: false, tokens: { [A]: sourcesFor(A, ['a1']) } });
    expect(await confirmRisk(deps, { mint: A })).toEqual({
      status: 'skipped',
      reason: 'no_providers',
    });
  });
});
