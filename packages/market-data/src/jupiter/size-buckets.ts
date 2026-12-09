/** SCORING §4.3 size buckets, in USD. */
export const EXIT_SIZE_BUCKETS_USD = [100, 250, 500, 1_000, 2_000, 5_000, 10_000, 25_000] as const;
export const QUOTE_TTL_MS = 60_000;

/** The next bucket up. Sizes above the largest bucket stand on their own. */
export const sizeBucketUsd = (sizeUsd: number): number =>
  EXIT_SIZE_BUCKETS_USD.find((bucket) => bucket >= sizeUsd) ?? sizeUsd;
