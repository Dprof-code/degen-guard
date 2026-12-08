import { describe, expect, it, vi } from 'vitest';

import type { SellQuote } from './client.js';
import { createQuoteCache, sizeBucketUsd } from './quote-cache.js';

const quote = { outAmount: '1' } as SellQuote;

describe('sizeBucketUsd', () => {
  it.each([
    [1, 100],
    [100, 100],
    [101, 250],
    [1_500, 2_000],
    [25_000, 25_000],
    [40_000, 40_000],
  ])('puts $%d in the %d bucket', (size, bucket) => {
    expect(sizeBucketUsd(size)).toBe(bucket);
  });
});

describe('quote cache', () => {
  it('asks once for a bucket until the quote is 60 s old', async () => {
    let now = 0;
    const cache = createQuoteCache(() => now);
    const load = vi.fn(() => Promise.resolve(quote));

    await Promise.all([cache.get('a', 120, load), cache.get('a', 250, load)]);
    now = 59_999;
    await cache.get('a', 200, load);
    expect(load.mock.calls).toEqual([[250]]);

    now = 60_000;
    await cache.get('a', 200, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps tokens and buckets apart', async () => {
    const cache = createQuoteCache(() => 0);
    const load = vi.fn(() => Promise.resolve(quote));

    await cache.get('a', 100, load);
    await cache.get('b', 100, load);
    await cache.get('a', 500, load);

    expect(load).toHaveBeenCalledTimes(3);
  });

  it('does not keep a missing quote', async () => {
    const cache = createQuoteCache(() => 0);
    const load = vi.fn(() => Promise.resolve(null));

    await cache.get('a', 100, load);
    await cache.get('a', 100, load);

    expect(load).toHaveBeenCalledTimes(2);
  });
});
