import { describe, expect, it } from 'vitest';

import type { RecordedResponse } from '../record/capture.js';
import { parseScenario } from './scenario.js';
import { outagesAt, stateAt, transformResponse } from './transform.js';

const pool = () => ({
  attributes: {
    address: 'POOL',
    reserve_in_usd: '1000000.0000',
    base_token_price_usd: '0.05',
    price_change_percentage: { h1: '-1.5', h24: '5' },
    volume_usd: { h1: '4000', h24: '90000' },
    transactions: { h1: { buys: 20, sells: 30, buyers: 12, sellers: 25 } },
    buy_volume_usd: { h1: '1000' },
    sell_volume_usd: { h1: '3000' },
  },
});
const response = (kind: string, body: unknown): RecordedResponse => ({
  sequence: 1,
  provider: 'coingecko',
  kind,
  request: {},
  fetchedAt: '2026-12-09T02:00:00.000Z',
  status: 200,
  body,
});
const steps = (yaml: string) => parseScenario(`name: t\nbase: b\nsteps:\n${yaml}`).steps;
type Attrs = {
  reserve_in_usd: string;
  price_change_percentage: { h1: string };
  transactions: { h1: { buys: number; sells: number; buyers: number; sellers: number } };
  buy_volume_usd: { h1: string };
  sell_volume_usd: { h1: string };
};
const attrs = (r: RecordedResponse): Attrs => {
  const first = (r.body as { data: { attributes: Attrs }[] }).data[0];
  if (!first) throw new Error('no pool in the response');
  return first.attributes;
};

const DRAIN = steps(`
  - at: "00:06:00"
    multiply: { liquidityUsd: 0.55 }
  - at: "00:06:30"
    set: { sellShareH1: 0.78, sellerSurge: 3.4, priceChangeH1: -22 }
  - at: "00:08:00"
    multiply: { liquidityUsd: 0.6 }
`);

describe('stateAt', () => {
  it('has nothing before the first step', () => {
    expect(stateAt(DRAIN, 359_999)).toEqual({});
  });

  it('multiplies stack: 0.55 then 0.6 is 0.33', () => {
    expect(stateAt(DRAIN, 480_000).liquidityUsd?.factor).toBeCloseTo(0.33);
  });

  it('a set starts the key over, and a later multiply applies to the set value', () => {
    const s = steps(`
  - at: "00:01:00"
    multiply: { liquidityUsd: 0.5 }
  - at: "00:02:00"
    set: { liquidityUsd: 200 }
  - at: "00:03:00"
    multiply: { liquidityUsd: 0.5 }
`);
    expect(stateAt(s, 90_000).liquidityUsd).toEqual({ absolute: null, factor: 0.5 });
    expect(stateAt(s, 150_000).liquidityUsd).toEqual({ absolute: 200, factor: 1 });
    expect(stateAt(s, 200_000).liquidityUsd).toEqual({ absolute: 200, factor: 0.5 });
  });
});

describe('outagesAt', () => {
  const s = steps(`
  - at: "00:03:00"
    fail: [coingecko, telegram]
  - at: "00:09:00"
    recover: [coingecko]
`);

  it('is empty before the first step, then lists who is failing', () => {
    expect([...outagesAt(s, 179_999)]).toEqual([]);
    expect([...outagesAt(s, 200_000)].sort()).toEqual(['coingecko', 'telegram']);
  });

  it('drops a target when it recovers, and keeps the others failing', () => {
    expect([...outagesAt(s, 600_000)]).toEqual(['telegram']);
  });
});

describe('authority steps', () => {
  const mint = (authority: string | null) =>
    response('mint_account', {
      result: {
        value: { data: { parsed: { info: { mintAuthority: authority, freezeAuthority: null } } } },
      },
    });
  const info = (r: RecordedResponse) =>
    (r.body as { result: { value: { data: { parsed: { info: Record<string, string | null> } } } } })
      .result.value.data.parsed.info;
  const on = steps(`
  - at: "00:05:00"
    set: { mintAuthorityActive: 1, freezeAuthorityActive: 1 }
`);
  const off = steps(`
  - at: "00:05:00"
    set: { mintAuthorityActive: 0 }
`);

  it('puts an authority on a revoked mint when its time comes', () => {
    const original = mint(null);
    expect(transformResponse(original, on, 100_000)).toBe(original);
    const after = info(transformResponse(original, on, 400_000));
    expect(after['mintAuthority']).toMatch(/^SIMAuthority/);
    expect(after['freezeAuthority']).toMatch(/^SIMAuthority/);
    expect(info(original)['mintAuthority']).toBeNull();
  });

  it('can also take an authority off', () => {
    expect(
      info(transformResponse(mint('RealAuthority'), off, 400_000))['mintAuthority'],
    ).toBeNull();
  });
});

describe('transformResponse', () => {
  const pools = (kind = 'pools_multi') => response(kind, { data: [pool()] });

  it('leaves a response alone before any step has happened', () => {
    const original = pools();
    expect(transformResponse(original, DRAIN, 0)).toBe(original);
  });

  it('does not change the recorded response itself', () => {
    const original = pools();
    transformResponse(original, DRAIN, 600_000);
    expect(attrs(original).reserve_in_usd).toBe('1000000.0000');
  });

  it('scales liquidity by the multiplier that applies at that time', () => {
    expect(attrs(transformResponse(pools(), DRAIN, 400_000))['reserve_in_usd']).toBe('550000');
    expect(attrs(transformResponse(pools(), DRAIN, 500_000))['reserve_in_usd']).toBe('330000');
  });

  it('sets price change, sell share and the seller surge', () => {
    const a = attrs(transformResponse(pools(), DRAIN, 400_000));
    expect(a.price_change_percentage.h1).toBe('-22');
    // 50 trades at a 0.78 sell share, and 37 traders.
    expect(a.transactions.h1).toMatchObject({ buys: 11, sells: 39 });
    expect(a.transactions.h1.buyers).toBe(8);
    // Sellers: 29 of 37 traders, then 3.4 times as many.
    expect(a.transactions.h1.sellers).toBe(Math.round(29 * 3.4));
    expect(a.sell_volume_usd.h1).toBe('3120');
    expect(a.buy_volume_usd.h1).toBe('880');
  });

  it('works on a single-pool response too', () => {
    const body = response('pool', { data: pool() });
    const result = transformResponse(body, DRAIN, 400_000);
    expect(
      (result.body as { data: { attributes: Record<string, string> } }).data.attributes[
        'reserve_in_usd'
      ],
    ).toBe('550000');
  });

  it('leaves candles, trades and other providers as recorded', () => {
    for (const kind of ['ohlcv', 'trades', 'token', 'top_holders', 'quote']) {
      const original = response(kind, { data: [pool()] });
      expect(transformResponse(original, DRAIN, 600_000)).toBe(original);
    }
  });

  it('skips a field the recording does not have', () => {
    const body = response('pools_multi', { data: [{ attributes: { address: 'P' } }] });
    expect(() => transformResponse(body, DRAIN, 600_000)).not.toThrow();
  });

  it('keeps a sell share between 0 and 1 when a multiply would push it past', () => {
    const s = steps(`
  - at: "00:00:00"
    multiply: { sellShareH1: 10 }
`);
    const a = attrs(transformResponse(pools(), s, 0));
    expect(a.transactions.h1.buys).toBe(0);
    expect(a.transactions.h1.sells).toBe(50);
  });
});
