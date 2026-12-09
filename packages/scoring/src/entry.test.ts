import { scoreResultSchema } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { scoreEntry } from './entry.js';
import { ago, missing, observations, observed } from './observations.test-support.js';

const healthy = scoreEntry(observations());
const factor = (result: typeof healthy, code: string) =>
  result.factors.find((f) => f.code === code);
const input = (result: typeof healthy, key: string) =>
  result.factors.flatMap((f) => f.inputs).find((i) => i.key === key);

const withoutLiquidity = observations({
  liquidityUsd: missing(),
  liquiditySeries: missing(),
});

const priceUp = (h1: number) => {
  const set = observations();
  return scoreEntry({ ...set, priceChange: { ...set.priceChange, h1: observed(h1) } });
};

describe('scoreEntry', () => {
  it('scores a fully observed token with every factor', () => {
    expect(healthy).toMatchObject({
      kind: 'entry',
      status: 'OK',
      coverage: 1,
      confidence: { value: 1, label: 'high' },
      scoringVersion: '2026.12-v1',
      asOf: '2026-12-09T12:00:00.000Z',
      overrides: [],
      flags: [],
    });
    expect(healthy.factors.map((f) => f.code)).toEqual(['E1', 'E2', 'E3', 'E4', 'E5', 'E6']);
    expect(scoreResultSchema.parse(healthy)).toEqual(healthy);
    const contributions = healthy.factors.reduce((sum, f) => sum + (f.contribution ?? 0), 0);
    expect(Math.abs(contributions - (healthy.value ?? 0))).toBeLessThanOrEqual(0.5);
  });

  it('computes the indicators from the observations', () => {
    expect(input(healthy, 'volumeAcceleration')?.raw).toBeCloseTo(1.8, 10);
    expect(input(healthy, 'buyShare.h1')?.raw).toBeCloseTo(0.55, 10);
    expect(input(healthy, 'turnover')?.raw).toBe(0.8);
    expect(input(healthy, 'buyerBalance.h6')?.raw).toBe(0.6);
    expect(input(healthy, 'liquidityChange1h')?.raw).toBeCloseTo(1.0101, 3);
    expect(input(healthy, 'holderGrowth24h')?.raw).toBeCloseTo(2.5641, 3);
  });

  it('lowers coverage by 0.20, never E3 to 0, when liquidity is unknown', () => {
    const result = scoreEntry(withoutLiquidity);

    expect(factor(result, 'E3')).toMatchObject({ value: null, contribution: null, coverage: 0 });
    expect(result.coverage).toBeCloseTo(healthy.coverage - 0.2, 10);
    expect(result.value).not.toBeNull();
  });

  it('keeps E3 going on its other inputs when there is no history yet', () => {
    const result = scoreEntry(observations({ liquiditySeries: missing() }));

    expect(factor(result, 'E3')?.coverage).toBe(0.65);
    expect(input(result, 'liquidityChange1h')).toMatchObject({ sub: null, status: 'missing' });
    expect(result.coverage).toBe(0.93);
    // Coverage alone would say `high`; a first analysis is limited to `medium`.
    expect(result.confidence).toEqual({ value: 0.79, label: 'medium' });
  });

  it('has no value when less than half the inputs are known', () => {
    const result = scoreEntry(
      observations({
        priceChange: { m15: missing(), h1: missing(), h6: missing(), h24: missing() },
        candles5m: missing(),
        liquidityUsd: missing(),
        liquiditySeries: missing(),
      }),
    );

    expect(result).toMatchObject({ value: null, status: 'INSUFFICIENT_DATA' });
    expect(result.coverage).toBeLessThan(0.5);
  });

  it('treats a zero denominator as missing', () => {
    const result = scoreEntry(
      observations({
        volumeUsd: { h1: observed('0'), h6: observed('0'), h24: observed('0') },
        liquidityUsd: observed('0'),
      }),
    );

    expect(input(result, 'volumeAcceleration')?.sub).toBeNull();
    expect(input(result, 'turnover')?.sub).toBeNull();
    // A known volume of zero is a fact, and scores 0.
    expect(input(result, 'volumeUsd.h24')?.sub).toBe(0);
  });

  it('scores a +150 % hour below a +20 % hour', () => {
    const steady = priceUp(20);
    const chasing = priceUp(150);

    expect(factor(chasing, 'E1')?.value).toBeLessThan(factor(steady, 'E1')?.value ?? 0);
    expect(chasing.value).toBeLessThan(steady.value ?? 0);
  });

  it.each([
    ['rising', [1, 2, 3], 100],
    ['higher than the first hour', [1, 3, 2], 60],
    ['higher than the second hour', [3, 1, 2], 60],
    ['falling', [3, 2, 1], 20],
    ['flat', [2, 2, 2], 20],
  ])('scores hourly lows that are %s', (_, lows, expected) => {
    const set = observations();
    const candles = (set.candles5m.value ?? []).map((candle, i) => {
      const low = String(lows[Math.floor(i / 12)]);
      return { ...candle, low };
    });
    const result = scoreEntry({ ...set, candles5m: observed(candles) });

    expect(input(result, 'higherLows')?.sub).toBe(expected);
  });

  it('marks what was computed from stale data and trusts it less', () => {
    const set = observations();
    const result = scoreEntry({
      ...set,
      candles5m: { ...set.candles5m, status: 'stale', observedAt: ago(15) },
    });

    expect(input(result, 'realizedVolatility')).toMatchObject({
      status: 'stale',
      observedAt: ago(15),
    });
    expect(result.value).toBe(healthy.value);
    expect(result.confidence.value).toBeLessThan(1);
  });

  it('gives the same answer for the same inputs', () => {
    expect(scoreEntry(observations())).toEqual(healthy);
  });
});
