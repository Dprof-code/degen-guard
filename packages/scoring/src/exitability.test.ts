import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { exitDetails, scoreExitability } from './exitability.js';
import { missing, observations, observed } from './testing.js';

const noQuote = { exitQuote: missing<never>() };
const onCurve = observed({ isLaunchpad: true, completed: false, graduationPct: 40 });

const quoted = (lossPct: number, method: 'jupiter_quote' | 'jupiter_quote_via_sol') =>
  observed({ sizeUsd: '500', outUsd: '0', lossPct, method, maxSizeForLossPct3: '2000' });

const lossSub = (lossPct: number) =>
  scoreExitability(observations({ exitQuote: quoted(lossPct, 'jupiter_quote') }), '500').score
    .factors[0]?.value;

describe('X1 execution cost', () => {
  it.each([
    [0.5, 100],
    [1, 92],
    [3, 75],
    [5, 60],
    [10, 35],
    [20, 12],
    [35, 0],
  ])('maps a %d %% loss to %d', (loss, score) => {
    expect(lossSub(loss)).toBe(score);
  });
});

describe('X2 volume support', () => {
  // $500 against `hourly × 24` of daily selling.
  const sub = (daily: string) =>
    scoreExitability(
      observations({ sellVolumeUsd: { h1: observed('1'), h24: observed(daily) } }),
      '500',
    ).score.factors[1]?.value;

  it.each([
    ['600000', 100], // 0.02 of an hour
    ['120000', 85], // 0.1
    ['24000', 50], // 0.5
    ['12000', 25], // 1
    ['4000', 0], // 3
  ])('with %s sold in a day scores %d', (daily, score) => {
    expect(sub(daily)).toBe(score);
  });

  it('scores no selling at all as the worst case', () => {
    expect(sub('0')).toBe(0);
  });
});

describe('scoreExitability', () => {
  it('uses the live quote with full confidence', () => {
    const { score, exit } = scoreExitability(observations(), '500');

    expect(score).toMatchObject({
      kind: 'exitability',
      status: 'OK',
      method: 'jupiter_quote',
      positionSizeUsd: 500,
      confidence: { label: 'high' },
    });
    expect(exit).toMatchObject({ estimatedLossPct: 0.4, maxSizeForLossPct3: '10000' });
    expect(exit?.note).toBeUndefined();
  });

  it('never promises more than the size when the quote beats the pool price', () => {
    const set = observations({ exitQuote: quoted(-0.5, 'jupiter_quote') });
    expect(exitDetails(set, '500')).toMatchObject({
      estimatedLossPct: 0,
      estimatedReceiveUsd: '500.00',
    });
  });

  it('lowers confidence slightly for a quote through SOL', () => {
    const { score } = scoreExitability(
      observations({ exitQuote: quoted(1, 'jupiter_quote_via_sol') }),
      '500',
    );
    expect(score.confidence.value).toBe(0.95);
  });

  it('falls back to a labelled pool estimate without a quote', () => {
    const { score, exit } = scoreExitability(observations(noQuote), '500');

    // 500 / 400,500 plus the 0.3 % pool fee.
    expect(exit).toMatchObject({
      method: 'amm_estimate',
      estimatedLossPct: 0.4248,
      estimatedReceiveUsd: '497.88',
      note: 'Estimated — no live quote.',
    });
    expect(score.method).toBe('amm_estimate');
    expect(score.confidence).toMatchObject({ value: 0.4, label: 'low' });
    expect(score.factors[0]?.inputs[0]?.status).toBe('estimated');
  });

  it.each([
    ['cpmm', 0.6],
    ['clmm', 0.4],
    ['dlmm', 0.4],
    ['unknown', 0.4],
  ] as const)('trusts the estimate on a %s pool %d', (dexType, confidence) => {
    const set = observations({ ...noQuote, primaryPoolDexType: observed(dexType) });
    expect(scoreExitability(set, '500').score.confidence.value).toBe(confidence);
  });

  it('assumes a 1 % fee when the pool reports none', () => {
    const set = observations({ ...noQuote, primaryPoolFeePct: missing() });

    expect(exitDetails(set, '500')).toMatchObject({
      estimatedLossPct: 1.1248,
      // 400,000 × 0.02 / 0.98
      maxSizeForLossPct3: '8163',
      note: 'Estimated — no live quote. Assumes a 1 % pool fee.',
    });
  });

  it('says no size is cheap when the fee alone exceeds 3 %', () => {
    const set = observations({ ...noQuote, primaryPoolFeePct: observed('4') });
    expect(exitDetails(set, '500')?.maxSizeForLossPct3).toBe('0');
  });

  it('does not use a quote made for another size', () => {
    expect(exitDetails(observations(), '5000')?.method).toBe('amm_estimate');
  });

  it('gives no estimate for a token still on its launch curve', () => {
    const { score, exit } = scoreExitability(observations({ launchpad: onCurve }), '500');

    expect(score).toMatchObject({ value: null, status: 'INSUFFICIENT_DATA', label: 'No estimate' });
    expect(exit).toMatchObject({
      method: 'bonding_curve',
      estimatedLossPct: null,
      note: 'Sold on a launchpad curve; exit estimate unavailable.',
    });
  });

  it('gives no score when there is neither a quote nor pool depth', () => {
    const set = observations({ ...noQuote, primaryPoolQuoteLiquidityUsd: missing() });

    expect(scoreExitability(set, '500')).toMatchObject({
      score: { value: null, status: 'INSUFFICIENT_DATA' },
      exit: null,
    });
  });

  it('never scores a larger sale above a smaller one on the same pool', () => {
    const size = fc.integer({ min: 10, max: 1_000_000 });
    fc.assert(
      fc.property(size, size, (a, b) => {
        const score = (usd: number) =>
          scoreExitability(observations(noQuote), String(usd)).score.value ?? 0;
        expect(score(Math.max(a, b))).toBeLessThanOrEqual(score(Math.min(a, b)));
      }),
    );
  });
});
