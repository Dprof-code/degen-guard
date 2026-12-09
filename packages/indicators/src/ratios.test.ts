import { describe, expect, it } from 'vitest';

import { acceleration, ratio, share } from './ratios.js';

describe('ratio', () => {
  it('divides', () => {
    expect(ratio(3, 4)).toBe(0.75);
    expect(ratio(0, 4)).toBe(0);
  });

  it.each([
    [null, 4],
    [3, null],
    [3, 0],
    [3, -1],
  ])('is null for %s over %s', (value, base) => {
    expect(ratio(value, base)).toBeNull();
  });
});

describe('share', () => {
  it('is the part of the two together', () => {
    expect(share(30, 70)).toBeCloseTo(0.3, 10);
    expect(share(0, 70)).toBe(0);
    expect(share(70, 0)).toBe(1);
  });

  it('is null when nothing traded or a side is unknown', () => {
    expect(share(0, 0)).toBeNull();
    expect(share(null, 70)).toBeNull();
    expect(share(30, null)).toBeNull();
  });
});

describe('acceleration', () => {
  it('is 1 when the last hour was average', () => {
    expect(acceleration(100, 2_400)).toBe(1);
    expect(acceleration(300, 2_400)).toBe(3);
  });

  it('is null without a day to compare against', () => {
    expect(acceleration(100, 0)).toBeNull();
    expect(acceleration(100, null)).toBeNull();
    expect(acceleration(null, 2_400)).toBeNull();
  });
});
