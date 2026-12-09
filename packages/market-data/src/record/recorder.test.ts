import { describe, expect, it } from 'vitest';

import type { Providers } from '../observe/collect.js';
import { recordToken, type RecorderClock } from './recorder.js';

const MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const SOL = 'So11111111111111111111111111111111111111112';
const POOL = 'C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg';

const pool = {
  attributes: { address: POOL, base_token_price_usd: '0.5', reserve_in_usd: '1000' },
  relationships: {
    base_token: { data: { id: `solana_${MINT}` } },
    quote_token: { data: { id: `solana_${SOL}` } },
  },
};

function stubs(listing: unknown) {
  const calls: Record<string, number> = {};
  const sold: bigint[] = [];
  const answer = (name: string, data: unknown) => () => {
    calls[name] = (calls[name] ?? 0) + 1;
    return Promise.resolve({ ok: true, data, observedAt: new Date(0) });
  };
  const providers = {
    coinGecko: {
      tokenPools: () => Promise.resolve(listing),
      poolsMulti: answer('poolsMulti', { data: [pool] }),
      token: answer('token', { data: { attributes: { decimals: 6 } } }),
      tokenInfo: answer('tokenInfo', {}),
      pool: answer('pool', {}),
      candles5m: answer('candles', {}),
      trades: answer('trades', {}),
      topHolders: answer('topHolders', {}),
      holdersChart: answer('holdersChart', {}),
    },
    solana: null,
    jupiter: {
      sellQuote: (_in: string, _out: string, units: bigint) => {
        sold.push(units);
        return Promise.resolve(null);
      },
    },
  } as unknown as Providers;
  return { providers, calls, sold };
}

function testClock() {
  let time = 0;
  const clock: RecorderClock = {
    now: () => time,
    sleep: (ms) => {
      time += ms;
      return Promise.resolve();
    },
  };
  return { clock, elapsed: () => time };
}

const listed = { ok: true, data: { data: [pool] }, observedAt: new Date(0) };

describe('recordToken', () => {
  it('polls each input as often as T1 asks', async () => {
    const { providers, calls, sold } = stubs(listed);
    const { clock, elapsed } = testClock();

    const result = await recordToken(providers, { mint: MINT, minutes: 30 }, clock);

    expect(result).toEqual({ outcome: 'ok', primaryPool: POOL, pools: [POOL] });
    expect(elapsed()).toBe(30 * 60 * 1000);
    expect(calls).toEqual({
      poolsMulti: 61,
      candles: 7,
      trades: 7,
      token: 2,
      tokenInfo: 2,
      pool: 1,
      topHolders: 1,
      holdersChart: 1,
    });
    // Eight size buckets, seven times; $100 at $0.50 with 6 decimals.
    expect(sold).toHaveLength(56);
    expect(sold[0]).toBe(200_000_000n);
  });

  it('records nothing more for a token without a usable pool', async () => {
    const { providers, calls } = stubs({ ok: true, data: { data: [] } });
    const result = await recordToken(providers, { mint: MINT, minutes: 1 }, testClock().clock);

    expect(result).toEqual({ outcome: 'not_supported' });
    expect(calls).toEqual({});
  });

  it('separates an unknown token from a provider failure', async () => {
    const down = stubs({ ok: false, reason: 'network' });
    const unknown = stubs({ ok: false, reason: 'not_found' });
    const run = (providers: Providers) =>
      recordToken(providers, { mint: MINT, minutes: 1 }, testClock().clock);

    await expect(run(down.providers)).resolves.toEqual({ outcome: 'unavailable' });
    await expect(run(unknown.providers)).resolves.toEqual({ outcome: 'not_supported' });
  });
});
