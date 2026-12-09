import { describe, expect, it } from 'vitest';

import { SOL_MINT, USDC_MINT } from '../observe/primary-pool.js';
import { createExitQuotes, sellAmount, type QuoteStore } from './exit-quotes.js';
import { sizeBucketUsd } from './size-buckets.js';

const MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
// $0.50 a token with 6 decimals: $1 is 2,000,000 base units.
const target = { mint: MINT, priceUsd: '0.5', decimals: 6 };

const quoted = (inputMint: string, outputMint: string, outAmount: string) => ({
  inputMint,
  outputMint,
  inAmount: '1',
  outAmount,
  priceImpactPct: null,
  route: [],
  observedAt: new Date('2026-12-09T12:00:00Z'),
  latencyMs: 1,
});

function memoryStore() {
  const values = new Map<string, { value: string; ttlMs: number }>();
  const store: QuoteStore = {
    read: (key) => Promise.resolve(values.get(key)?.value ?? null),
    write: (key, value, ttlMs) => Promise.resolve(values.set(key, { value, ttlMs })),
  };
  return { store, values };
}

/** Loses 1 % per $1,000 sold. */
function setup(route: (outputMint: string) => boolean = () => true) {
  const calls: { inputMint: string; outputMint: string; amount: bigint }[] = [];
  const { store, values } = memoryStore();
  const quotes = createExitQuotes({
    store,
    jupiter: {
      sellQuote: (inputMint, outputMint, amount) => {
        calls.push({ inputMint, outputMint, amount });
        if (inputMint === SOL_MINT) {
          return Promise.resolve(quoted(inputMint, outputMint, '100000000')); // $100
        }
        if (!route(outputMint)) return Promise.resolve(null);
        const sizeUsd = Number(amount) / 2_000_000;
        const outUsd = sizeUsd * (1 - sizeUsd / 100_000);
        const outAmount = outputMint === USDC_MINT ? outUsd * 1e6 : (outUsd / 100) * 1e9; // SOL at $100
        return Promise.resolve(quoted(inputMint, outputMint, String(Math.round(outAmount))));
      },
    },
  });
  return { quotes, calls, values };
}

describe('size buckets', () => {
  it.each([
    [10, 100],
    [100, 100],
    [101, 250],
    [25_000, 25_000],
    [40_000, 40_000],
  ])('puts $%d in the $%d bucket', (size, bucket) => {
    expect(sizeBucketUsd(size)).toBe(bucket);
  });
});

describe('sellAmount', () => {
  it('converts dollars to base units, or null when it cannot', () => {
    expect(sellAmount('100', '0.5', 6)).toBe(200_000_000n);
    expect(sellAmount('100', null, 6)).toBeNull();
    expect(sellAmount('100', '0', 6)).toBeNull();
    expect(sellAmount('100', '0.5', null)).toBeNull();
  });
});

describe('estimate', () => {
  it('quotes the bucket and reports the loss', async () => {
    const { quotes, calls } = setup();

    await expect(quotes.estimate(target, '800')).resolves.toEqual({
      bucketUsd: 1000,
      lossPct: 1,
      method: 'jupiter_quote',
      observedAt: '2026-12-09T12:00:00.000Z',
    });
    expect(calls).toEqual([{ inputMint: MINT, outputMint: USDC_MINT, amount: 2_000_000_000n }]);
  });

  it('asks Jupiter once for two requests within a minute, even at once', async () => {
    const { quotes, calls, values } = setup();

    await Promise.all([quotes.estimate(target, '500'), quotes.estimate(target, '400')]);
    await quotes.estimate(target, '500');

    expect(calls).toHaveLength(1);
    expect(values.get(`${MINT}:500`)?.ttlMs).toBe(60_000);
  });

  it('goes through SOL when there is no USDC route', async () => {
    const { quotes } = setup((outputMint) => outputMint === SOL_MINT);

    await expect(quotes.estimate(target, '1000')).resolves.toMatchObject({
      method: 'jupiter_quote_via_sol',
      lossPct: 1,
    });
  });

  it('has no estimate, and keeps none, without any route', async () => {
    const { quotes, calls, values } = setup(() => false);

    await expect(quotes.estimate(target, '500')).resolves.toBeNull();
    await expect(quotes.estimate(target, '500')).resolves.toBeNull();
    expect(calls).toHaveLength(4);
    expect(values.size).toBe(0);
  });

  it('works when the cache cannot be reached', async () => {
    const quotes = createExitQuotes({
      store: {
        read: () => Promise.reject(new Error('down')),
        write: () => Promise.reject(new Error('down')),
      },
      jupiter: { sellQuote: () => Promise.resolve(quoted(MINT, USDC_MINT, '495000000')) },
    });

    await expect(quotes.estimate(target, '500')).resolves.toMatchObject({ lossPct: 1 });
  });
});

describe('maxSizeUsd', () => {
  it('finds the largest bucket losing at most 3 % in 4 quotes at most', async () => {
    const { quotes, calls } = setup();

    // $2,000 loses 2 %, $5,000 loses 5 %.
    await expect(quotes.maxSizeUsd(target)).resolves.toBe('2000');
    expect(calls.length).toBeLessThanOrEqual(4);
  });

  it('says 0 when even the smallest size loses more', async () => {
    const quotes = createExitQuotes({
      store: memoryStore().store,
      jupiter: { sellQuote: () => Promise.resolve(quoted(MINT, USDC_MINT, '1')) },
    });
    await expect(quotes.maxSizeUsd(target)).resolves.toBe('0');
  });

  it('is unknown when a quote is missing', async () => {
    await expect(setup(() => false).quotes.maxSizeUsd(target)).resolves.toBeNull();
  });
});
