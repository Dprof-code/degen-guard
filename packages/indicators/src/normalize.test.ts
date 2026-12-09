import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { logRamp, pw, toNumber, type Point } from './normalize.js';

// SCORING §4.1, E1 `priceChange.h1`: rises, plateaus and tapers.
const TABLE: Point[] = [
  [-30, 0],
  [-10, 20],
  [0, 45],
  [5, 75],
  [15, 100],
  [60, 100],
  [150, 50],
  [400, 15],
];

describe('pw', () => {
  it.each(TABLE)('returns the score of breakpoint %d', (x, y) => {
    expect(pw(x, TABLE)).toBe(y);
  });

  const midpoints = TABLE.slice(1).map(([x1, y1], i) => {
    const [x0, y0] = TABLE[i] as Point;
    return [(x0 + x1) / 2, (y0 + y1) / 2] as const;
  });

  it.each(midpoints)('interpolates halfway at %d', (x, y) => {
    expect(pw(x, TABLE)).toBeCloseTo(y, 10);
  });

  it('is flat outside the table', () => {
    expect(pw(-1_000, TABLE)).toBe(0);
    expect(pw(10_000, TABLE)).toBe(15);
  });

  it('returns null for a missing or impossible input, never 0', () => {
    expect(pw(null, TABLE)).toBeNull();
    expect(pw(Number.NaN, TABLE)).toBeNull();
    expect(pw(Number.POSITIVE_INFINITY, TABLE)).toBeNull();
  });

  it('refuses an empty table', () => {
    expect(() => pw(1, [])).toThrow(RangeError);
  });

  it('always stays within 0 to 100', () => {
    const coordinate = fc.double({ min: -1e9, max: 1e9, noNaN: true });
    const score = fc.double({ min: 0, max: 100, noNaN: true });
    const table = fc
      .uniqueArray(fc.tuple(coordinate, score), {
        minLength: 1,
        maxLength: 10,
        selector: ([x]) => x,
      })
      .map((points) => points.sort(([a], [b]) => a - b));

    fc.assert(
      fc.property(fc.double({ noNaN: true }), table, (x, points) => {
        const result = pw(x, points);
        if (!Number.isFinite(x)) return result === null;
        return result !== null && result >= 0 && result <= 100;
      }),
      { numRuns: 1_000 },
    );
  });
});

describe('logRamp', () => {
  it('is 0 at the lower bound and 100 at the upper', () => {
    expect(logRamp(10_000, 10_000, 1_000_000)).toBe(0);
    expect(logRamp(1_000_000, 10_000, 1_000_000)).toBe(100);
  });

  it('is 50 at the geometric midpoint', () => {
    expect(logRamp(100_000, 10_000, 1_000_000)).toBeCloseTo(50, 10);
  });

  it('is flat outside the bounds', () => {
    expect(logRamp(5, 10_000, 1_000_000)).toBe(0);
    expect(logRamp(1e12, 10_000, 1_000_000)).toBe(100);
  });

  it('scores zero or less as 0 but a missing input as null', () => {
    expect(logRamp(0, 1, 720)).toBe(0);
    expect(logRamp(-3, 1, 720)).toBe(0);
    expect(logRamp(null, 1, 720)).toBeNull();
  });
});

describe('toNumber', () => {
  it('reads decimal strings and rejects anything else', () => {
    expect(toNumber('0.000012')).toBe(0.000012);
    expect(toNumber(null)).toBeNull();
    expect(toNumber('')).toBeNull();
    expect(toNumber('n/a')).toBeNull();
  });
});
