import { scoreResultSchema } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { composeScore, labelFor, subIndicator, type Factor } from './compose.js';

const AS_OF = '2026-12-09T12:00:00.000Z';
const observed = (status: 'observed' | 'stale' | 'estimated' = 'observed') => ({
  value: 1,
  status,
  source: 'coingecko' as const,
  observedAt: AS_OF,
  ingestedAt: AS_OF,
});

const input = (sub: number | null, weight = 1, status?: 'stale' | 'estimated') =>
  subIndicator('x', weight, [observed(status)], { raw: sub, sub });

const factor = (code: string, weight: number, ...inputs: Factor['inputs']): Factor => ({
  code,
  name: code,
  weight,
  inputs,
});

const score = (...factors: Factor[]) => composeScore('entry', factors, { asOf: AS_OF });

describe('composeScore', () => {
  it('weights sub-indicators inside factors, then factors', () => {
    const result = score(
      factor('A', 75, input(100, 0.5), input(50, 0.5)),
      factor('B', 25, input(0)),
    );

    expect(result.value).toBe(56); // (75·75 + 25·0) / 100 = 56.25
    expect(result.factors.map((f) => [f.value, f.contribution])).toEqual([
      [75, 56.25],
      [0, 0],
    ]);
    expect(result).toMatchObject({ coverage: 1, status: 'OK', label: 'Mixed — be careful' });
    expect(scoreResultSchema.parse(result)).toEqual(result);
  });

  it('leaves a missing input out instead of counting it as 0', () => {
    const result = score(factor('A', 50, input(80, 0.6), input(null, 0.4)), factor('B', 50));

    expect(result.factors[0]).toMatchObject({ value: 80, coverage: 0.6 });
    expect(result.factors[0]?.inputs[1]).toMatchObject({ sub: null, status: 'missing' });
  });

  it('gives no value below half coverage, and one at exactly half', () => {
    const half = score(factor('A', 50, input(90)), factor('B', 50, input(null)));
    expect(half).toMatchObject({ value: 90, coverage: 0.5, status: 'OK' });

    const less = score(factor('A', 49, input(90)), factor('B', 51, input(null)));
    expect(less).toMatchObject({
      value: null,
      coverage: 0.49,
      status: 'INSUFFICIENT_DATA',
      label: 'Not enough data',
    });
  });

  it('gives no value when nothing is known', () => {
    const result = score(factor('A', 100, input(null)));
    expect(result).toMatchObject({ value: null, coverage: 0, status: 'INSUFFICIENT_DATA' });
    expect(result.factors[0]).toMatchObject({ value: null, contribution: null });
  });

  it('lowers confidence for stale inputs by their weight in the score', () => {
    const fresh = score(factor('A', 80, input(50)), factor('B', 20, input(50)));
    expect(fresh.confidence).toEqual({ value: 1, label: 'high' });

    const stale = score(factor('A', 80, input(50, 1, 'stale')), factor('B', 20, input(50)));
    expect(stale.confidence).toEqual({ value: 0.6, label: 'medium' });

    const estimated = score(factor('A', 100, input(50, 1, 'estimated')));
    expect(estimated.confidence.value).toBe(1);
  });

  it('multiplies confidence by the quote method', () => {
    const result = composeScore('exitability', [factor('X', 1, input(50))], {
      asOf: AS_OF,
      methodMultiplier: 0.4,
    });
    expect(result.confidence).toEqual({ value: 0.4, label: 'low' });
  });
});

describe('labelFor', () => {
  it.each([
    [100, 'Few warning signs found'],
    [80, 'Few warning signs found'],
    [79, 'Some caution'],
    [65, 'Some caution'],
    [45, 'Caution'],
    [25, 'High risk'],
    [24, 'Very high risk'],
    [0, 'Very high risk'],
    [null, 'Not enough data'],
  ])('calls a safety score of %s "%s"', (value, label) => {
    expect(labelFor('safety', value)).toBe(label);
  });
});
