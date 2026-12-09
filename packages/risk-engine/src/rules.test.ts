import { AS_OF, ago, missing, observations, observed } from '@degenguard/scoring/testing';
import type { RiskRuleCode, TokenObservationSet } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { detectRules, type Detection, type RuleInput } from './rules.js';

const NOW = new Date(AS_OF);

function run(changes: Partial<TokenObservationSet> = {}, extra: Partial<RuleInput> = {}) {
  const input: RuleInput = {
    set: observations(changes),
    now: NOW,
    tier: 2,
    criticalFlags: [],
    safety: { value: 80, confidence: 'high' },
    memos: {},
    ...extra,
  };
  return detectRules(input);
}
const get = (detections: Detection[], rule: RiskRuleCode) => {
  const found = detections.find((d) => d.rule === rule);
  if (!found) throw new Error(`no ${rule}`);
  return found;
};

const liquidity = (current: string, ...history: [minutesAgo: number, usd: string][]) => ({
  liquidityUsd: observed(current),
  liquiditySeries: observed(history.map(([m, usd]) => ({ at: ago(m), liquidityUsd: usd }))),
});

describe('a healthy token', () => {
  it('fires nothing', () => {
    const firing = run().filter((d) => d.firing === true);
    expect(firing.map((d) => d.rule)).toEqual([]);
  });
});

describe('R_LIQ_DROP_FAST', () => {
  it('fires at 75 % of the value 15 minutes earlier, as high', () => {
    const d = get(run(liquidity('75000', [16, '100000'])), 'R_LIQ_DROP_FAST');
    expect(d).toMatchObject({ firing: true, severity: 'high', confirmation: 'fetch' });
    expect(d.evidence).toMatchObject({ before: 100000, after: 75000, threshold: 0.75 });
  });

  it('does not fire just above 75 %', () => {
    expect(get(run(liquidity('75100', [16, '100000'])), 'R_LIQ_DROP_FAST').firing).toBe(false);
  });

  it('is critical at 60 % or below', () => {
    expect(get(run(liquidity('60000', [16, '100000'])), 'R_LIQ_DROP_FAST').severity).toBe(
      'critical',
    );
  });

  it('is critical when liquidity falls below $5,000', () => {
    expect(get(run(liquidity('4000', [16, '5500'])), 'R_LIQ_DROP_FAST').severity).toBe('critical');
  });

  it('cannot tell without a reading from about 15 minutes ago', () => {
    expect(get(run(liquidity('10', [5, '100000'])), 'R_LIQ_DROP_FAST').firing).toBeNull();
    expect(get(run(liquidity('10', [90, '100000'])), 'R_LIQ_DROP_FAST').firing).toBeNull();
    expect(get(run({ liquidityUsd: missing() }), 'R_LIQ_DROP_FAST').firing).toBeNull();
  });
});

describe('R_LIQ_DROP_SLOW', () => {
  it('fires at 60 % of the six hour peak', () => {
    const d = get(run(liquidity('60000', [300, '100000'], [10, '70000'])), 'R_LIQ_DROP_SLOW');
    expect(d).toMatchObject({ firing: true, severity: 'high', confirmation: 'consecutive' });
  });
  it('ignores a peak older than six hours', () => {
    expect(
      get(run(liquidity('50000', [400, '100000'], [10, '55000'])), 'R_LIQ_DROP_SLOW').firing,
    ).toBe(false);
  });
});

describe('R_LIQ_FLOOR', () => {
  it('fires below $5,000 and not at it', () => {
    expect(get(run(liquidity('4999.99')), 'R_LIQ_FLOOR')).toMatchObject({
      firing: true,
      severity: 'critical',
    });
    expect(get(run(liquidity('5000')), 'R_LIQ_FLOOR').firing).toBe(false);
  });
});

describe('R_SELL_PRESSURE', () => {
  const pressure = {
    buyVolumeUsd: { h1: observed('2000'), h24: observed('1') },
    sellVolumeUsd: { h1: observed('8000'), h24: observed('1') },
    txns: {
      h1: observed({ buys: 10, sells: 90, buyers: 8, sellers: 60 }),
      h6: observed({ buys: 1, sells: 1, buyers: 1, sellers: 1 }),
      h24: observed({ buys: 100, sells: 100, buyers: 100, sellers: 240 }),
    },
    priceChange: { m15: observed(-1), h1: observed(-20), h6: observed(0), h24: observed(0) },
  } satisfies Partial<TokenObservationSet>;

  it('fires when all three conditions hold', () => {
    expect(get(run(pressure), 'R_SELL_PRESSURE').firing).toBe(true);
  });
  it('needs all three', () => {
    expect(
      get(
        run({ ...pressure, priceChange: { ...pressure.priceChange, h1: observed(-10) } }),
        'R_SELL_PRESSURE',
      ).firing,
    ).toBe(false);
    expect(
      get(
        run({ ...pressure, sellVolumeUsd: { h1: observed('4000'), h24: observed('1') } }),
        'R_SELL_PRESSURE',
      ).firing,
    ).toBe(false);
    const calm = {
      ...pressure.txns,
      h1: observed({ buys: 10, sells: 90, buyers: 8, sellers: 20 }),
    };
    expect(get(run({ ...pressure, txns: calm }), 'R_SELL_PRESSURE').firing).toBe(false);
  });
});

describe('R_PRICE_CRASH', () => {
  const crash = (m15: number) => ({
    priceChange: { m15: observed(m15), h1: observed(0), h6: observed(0), h24: observed(0) },
  });
  it('fires at -30 % with volume in the last 15 minutes', () => {
    expect(get(run(crash(-30)), 'R_PRICE_CRASH')).toMatchObject({
      firing: true,
      confirmation: 'fetch',
    });
    expect(get(run(crash(-29)), 'R_PRICE_CRASH').firing).toBe(false);
  });
  it('does not fire without any volume', () => {
    const dead = observations().candles5m.value?.map((c) => ({ ...c, volumeUsd: '0' })) ?? [];
    expect(get(run({ ...crash(-50), candles5m: observed(dead) }), 'R_PRICE_CRASH').firing).toBe(
      false,
    );
  });
});

describe('R_LARGE_HOLDER_EXIT', () => {
  const holders = (...pairs: ([string, number] | [string, number, string])[]) =>
    observed(
      pairs.map(([address, pct, label]) => ({
        address,
        percentage: String(pct),
        label: label ?? null,
      })),
    );

  it('needs an earlier snapshot to compare with', () => {
    const d = get(run({ topHolders: holders(['a', 8]) }), 'R_LARGE_HOLDER_EXIT');
    expect(d.firing).toBe(false);
    expect(d.memo).toBeDefined();
  });

  it('fires when a 5 % holder cuts its balance by half', () => {
    const first = get(run({ topHolders: holders(['a', 8]) }), 'R_LARGE_HOLDER_EXIT');
    const next = observed([{ address: 'a', percentage: '3.9', label: null }]);
    next.observedAt = ago(-30);
    const d = get(
      run({ topHolders: next }, { memos: { R_LARGE_HOLDER_EXIT: first.memo } }),
      'R_LARGE_HOLDER_EXIT',
    );
    expect(d.firing).toBe(true);
  });

  it('ignores labelled exchange and pool accounts', () => {
    const first = get(run({ topHolders: holders(['cex', 9, 'Binance']) }), 'R_LARGE_HOLDER_EXIT');
    const next = observed([{ address: 'cex', percentage: '1', label: 'Binance' }]);
    next.observedAt = ago(-30);
    expect(
      get(
        run({ topHolders: next }, { memos: { R_LARGE_HOLDER_EXIT: first.memo } }),
        'R_LARGE_HOLDER_EXIT',
      ).firing,
    ).toBe(false);
  });

  it('does nothing twice on the same snapshot', () => {
    const first = get(run({ topHolders: holders(['a', 8]) }), 'R_LARGE_HOLDER_EXIT');
    expect(
      get(
        run({ topHolders: holders(['a', 1]) }, { memos: { R_LARGE_HOLDER_EXIT: first.memo } }),
        'R_LARGE_HOLDER_EXIT',
      ).firing,
    ).toBeNull();
  });
});

describe('R_LARGE_SELL', () => {
  const sells = (usd: string) =>
    observed([{ at: ago(1), kind: 'sell' as const, volumeUsd: usd, wallet: 'w' }]);
  it('fires for one sell of 5 % of liquidity, as a warning', () => {
    const d = get(run({ ...liquidity('100000'), trades: sells('5000') }), 'R_LARGE_SELL');
    expect(d).toMatchObject({ firing: true, severity: 'warning' });
    expect(get(run({ ...liquidity('100000'), trades: sells('4999') }), 'R_LARGE_SELL').firing).toBe(
      false,
    );
  });
  it('ignores buys', () => {
    const buys = observed([{ at: ago(1), kind: 'buy' as const, volumeUsd: '90000', wallet: 'w' }]);
    expect(get(run({ ...liquidity('100000'), trades: buys }), 'R_LARGE_SELL').firing).toBe(false);
  });
});

describe('R_AUTHORITY_CHANGE', () => {
  it('learns the first reading without firing', () => {
    const d = get(
      run({ mintAuthority: observed('revoked'), freezeAuthority: observed('revoked') }),
      'R_AUTHORITY_CHANGE',
    );
    expect(d.firing).toBe(false);
    expect(d.memo).toMatchObject({ mint: 'revoked', freeze: 'revoked' });
  });
  it('fires when a revoked authority comes back, as critical', () => {
    const memos = { R_AUTHORITY_CHANGE: { mint: 'revoked', freeze: 'revoked' } };
    const d = get(run({ mintAuthority: observed('active') }, { memos }), 'R_AUTHORITY_CHANGE');
    expect(d).toMatchObject({ firing: true, severity: 'critical', confirmation: 'fetch' });
  });
  it('fires when a permanent delegate appears', () => {
    const memos = { R_AUTHORITY_CHANGE: { delegate: false, hook: false } };
    const token2022Extensions = observed({
      permanentDelegate: true,
      transferHook: false,
      transferFeeBps: null,
    });
    expect(get(run({ token2022Extensions }, { memos }), 'R_AUTHORITY_CHANGE').firing).toBe(true);
  });
  it('keeps what it knew when an authority reads as unknown', () => {
    const memos = { R_AUTHORITY_CHANGE: { mint: 'revoked' } };
    const d = get(run({ mintAuthority: missing() }, { memos }), 'R_AUTHORITY_CHANGE');
    expect(d.firing).toBe(false);
    expect(d.memo).toMatchObject({ mint: 'revoked' });
  });
});

describe('R_NEW_CRITICAL_FLAG', () => {
  it('does not fire for a flag present when monitoring began', () => {
    const d = get(run({}, { criticalFlags: ['HONEYPOT'] }), 'R_NEW_CRITICAL_FLAG');
    expect(d.firing).toBe(false);
    expect(d.memo).toEqual({ critical: ['HONEYPOT'] });
  });
  it('fires for a flag that was not there before', () => {
    const memos = { R_NEW_CRITICAL_FLAG: { critical: [] } };
    const d = get(run({}, { criticalFlags: ['LIQUIDITY_COLLAPSE'], memos }), 'R_NEW_CRITICAL_FLAG');
    expect(d).toMatchObject({ firing: true, severity: 'critical' });
    expect(d.evidence).toEqual({ metric: 'flags', added: ['LIQUIDITY_COLLAPSE'] });
  });
});

describe('R_SAFETY_DROP', () => {
  const at = (minutes: number, value: number) => ({ at: NOW.getTime() - minutes * 60_000, value });
  it('fires when Safety fell 20 points within the hour', () => {
    const memos = { R_SAFETY_DROP: { history: [at(40, 85), at(20, 80)] } };
    const d = get(run({}, { safety: { value: 65, confidence: 'high' }, memos }), 'R_SAFETY_DROP');
    expect(d).toMatchObject({ firing: true, severity: 'high' });
  });
  it('ignores a peak older than an hour and a drop of 19', () => {
    const old = { R_SAFETY_DROP: { history: [at(90, 95)] } };
    expect(
      get(run({}, { safety: { value: 60, confidence: 'high' }, memos: old }), 'R_SAFETY_DROP')
        .firing,
    ).toBe(false);
    const small = { R_SAFETY_DROP: { history: [at(10, 80)] } };
    expect(
      get(run({}, { safety: { value: 61, confidence: 'high' }, memos: small }), 'R_SAFETY_DROP')
        .firing,
    ).toBe(false);
  });
  it('does not trust a low-confidence score', () => {
    const memos = { R_SAFETY_DROP: { history: [at(10, 90)] } };
    const d = get(run({}, { safety: { value: 10, confidence: 'low' }, memos }), 'R_SAFETY_DROP');
    expect(d.firing).toBeNull();
    expect(d.memo).toEqual({ history: [at(10, 90)] });
  });
});

describe('R_DATA_STALE', () => {
  const stale = (minutes: number) => ({
    liquidityUsd: { ...observed('50000'), observedAt: ago(minutes) },
  });
  it('fires for a tier 1 token with pool data over five minutes old, as info', () => {
    expect(get(run(stale(6), { tier: 1 }), 'R_DATA_STALE')).toMatchObject({
      firing: true,
      severity: 'info',
    });
    expect(get(run(stale(4), { tier: 1 }), 'R_DATA_STALE').firing).toBe(false);
  });
  it('only applies to tier 1', () => {
    expect(get(run(stale(60), { tier: 2 }), 'R_DATA_STALE').firing).toBe(false);
  });
});
