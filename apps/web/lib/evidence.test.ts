import { describe, expect, it } from 'vitest';

import { evidenceRows, evidenceShift } from './evidence';

describe('evidenceShift', () => {
  it('scales both bars to the larger value', () => {
    expect(evidenceShift({ metric: 'liquidityUsd', before: 100_000, after: 54_000 })).toEqual({
      before: '$100.0K',
      after: '$54,000',
      beforeWidth: 100,
      afterWidth: 54,
    });
  });

  it('is absent without both numbers, or with nothing to scale', () => {
    expect(evidenceShift({ after: 5 })).toBeNull();
    expect(evidenceShift({ before: 0, after: 0 })).toBeNull();
    expect(evidenceShift({ before: -1, after: 2 })).toBeNull();
    expect(evidenceShift(null)).toBeNull();
    expect(evidenceShift('text')).toBeNull();
  });
});

describe('evidenceRows', () => {
  it('names the rows in plain words and formats money, shares and ratios', () => {
    const rows = evidenceRows({
      metric: 'liquidityUsd',
      before: 100_000,
      after: 54_000,
      ratio: 0.54,
      window: '15m',
      threshold: 0.6,
    });
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(byLabel['Measured']).toBe('Liquidity');
    expect(byLabel['Now as a share of before']).toBe('54%');
    expect(byLabel['Over']).toBe('15m');
    expect(byLabel['Now']).toBe('$54,000');
  });

  it('skips nested and empty values and survives odd input', () => {
    expect(evidenceRows({ nested: { a: 1 }, none: null, value: 2 })).toEqual([
      { label: 'Value', value: '2' },
    ]);
    expect(evidenceRows(undefined)).toEqual([]);
    expect(evidenceRows([1, 2])).toEqual([]);
  });
});

describe('evidenceRows for a price alert', () => {
  it('names the metric and writes the time for people', () => {
    const rows = evidenceRows({
      value: 1,
      metric: 'priceUsd',
      threshold: '0.5',
      observedAt: '2026-12-09T11:56:55.641Z',
    });
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(byLabel['Measured']).toBe('Price');
    expect(byLabel['Data from']).not.toContain('2026-12-09T');
  });
});
