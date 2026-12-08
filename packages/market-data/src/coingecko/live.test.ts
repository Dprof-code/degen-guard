import { describe, expect, it, vi } from 'vitest';

import { cached, planRatePerMinute } from './live.js';

describe('planRatePerMinute', () => {
  it('takes the configured share of the plan limit', () => {
    expect(planRatePerMinute(500, 0.8)).toBe(400);
    expect(planRatePerMinute(1000, 0.5)).toBe(500);
  });

  it.each([
    [null, 0.8],
    [0, 0.8],
    [500, 0],
    [500, 1.5],
  ])('falls back to 400 for limit %s and fraction %s', (limit, fraction) => {
    expect(planRatePerMinute(limit, fraction)).toBe(400);
  });
});

describe('cached', () => {
  it('re-reads only after the time limit', async () => {
    let now = 0;
    const read = vi.fn(() => Promise.resolve(read.mock.calls.length));
    const value = cached(read, 60_000, () => now);

    expect(await value()).toBe(1);
    now = 59_999;
    expect(await value()).toBe(1);
    now = 60_000;
    expect(await value()).toBe(2);
  });
});
