import type { SellQuote } from './client.js';

/** SCORING §3 size buckets, in USD. */
export const EXIT_SIZE_BUCKETS_USD = [100, 250, 500, 1_000, 2_000, 5_000, 10_000, 25_000] as const;
export const QUOTE_TTL_MS = 60_000;

/** The next bucket up. Sizes above the largest bucket stand on their own. */
export const sizeBucketUsd = (sizeUsd: number): number =>
  EXIT_SIZE_BUCKETS_USD.find((bucket) => bucket >= sizeUsd) ?? sizeUsd;

/** One quote per token and size bucket a minute, shared by callers waiting for it. */
export function createQuoteCache(now: () => number = Date.now) {
  const entries = new Map<string, { at: number; quote: Promise<SellQuote | null> }>();

  return {
    get(
      mint: string,
      sizeUsd: number,
      load: (bucketUsd: number) => Promise<SellQuote | null>,
    ): Promise<SellQuote | null> {
      const bucket = sizeBucketUsd(sizeUsd);
      const key = `${mint}:${String(bucket)}`;
      const hit = entries.get(key);
      if (hit && now() - hit.at < QUOTE_TTL_MS) return hit.quote;

      for (const [other, entry] of entries) {
        if (now() - entry.at >= QUOTE_TTL_MS) entries.delete(other);
      }
      // A missing quote is not kept, so the next caller tries again.
      const quote = load(bucket).then(
        (value) => {
          if (value === null) entries.delete(key);
          return value;
        },
        (error: unknown) => {
          entries.delete(key);
          throw error;
        },
      );
      entries.set(key, { at: now(), quote });
      return quote;
    },
  };
}
