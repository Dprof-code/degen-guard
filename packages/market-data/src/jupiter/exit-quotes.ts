// What selling a USD amount would return, from Jupiter quotes (SCORING §4.3).
// Quotes only: nothing is ever swapped.
import { Decimal } from 'decimal.js';

import { toDecimal } from '../observe/observed.js';
import { SOL_MINT, USDC_MINT } from '../observe/primary-pool.js';
import type { JupiterClient } from './client.js';
import { EXIT_SIZE_BUCKETS_USD, QUOTE_TTL_MS, sizeBucketUsd } from './size-buckets.js';

const USDC_DECIMALS = 6;
const ONE_SOL = 1_000_000_000n;
const MAX_LOSS_PCT = 3;

export type ExitEstimate = {
  /** The size that was quoted: the requested size rounded up to a bucket. */
  bucketUsd: number;
  lossPct: number;
  method: 'jupiter_quote' | 'jupiter_quote_via_sol';
  observedAt: string;
};

export type ExitTarget = { mint: string; priceUsd: string | null; decimals: number | null };

/** Where quotes are kept between requests (Redis in the apps). */
export type QuoteStore = {
  read: (key: string) => Promise<string | null>;
  write: (key: string, value: string, ttlMs: number) => Promise<unknown>;
};

/** Base units worth `sizeUsd` at the pool price, or null when that cannot be computed. */
export function sellAmount(
  sizeUsd: string,
  priceUsd: string | null,
  decimals: number | null,
): bigint | null {
  const price = toDecimal(priceUsd);
  if (!price?.greaterThan(0) || decimals === null) return null;
  const units = new Decimal(sizeUsd).dividedBy(price).times(new Decimal(10).pow(decimals));
  return BigInt(units.floor().toFixed());
}

const lossPct = (outUsd: Decimal, bucketUsd: number) =>
  new Decimal(1).minus(outUsd.dividedBy(bucketUsd)).times(100).toDecimalPlaces(4).toNumber();

export function createExitQuotes(options: {
  jupiter: Pick<JupiterClient, 'sellQuote'>;
  store: QuoteStore;
}) {
  const { jupiter, store } = options;
  const pending = new Map<string, Promise<ExitEstimate | null>>();

  async function quote(target: ExitTarget, bucketUsd: number): Promise<ExitEstimate | null> {
    const { mint } = target;
    const units = sellAmount(String(bucketUsd), target.priceUsd, target.decimals);
    if (units === null || mint === USDC_MINT) return null;

    const direct = await jupiter.sellQuote(mint, USDC_MINT, units);
    if (direct) {
      const out = new Decimal(direct.outAmount).dividedBy(10 ** USDC_DECIMALS);
      return {
        bucketUsd,
        lossPct: lossPct(out, bucketUsd),
        method: 'jupiter_quote',
        observedAt: direct.observedAt.toISOString(),
      };
    }

    if (mint === SOL_MINT) return null;
    const viaSol = await jupiter.sellQuote(mint, SOL_MINT, units);
    if (!viaSol) return null;
    const sol = await jupiter.sellQuote(SOL_MINT, USDC_MINT, ONE_SOL);
    if (!sol) return null;
    // Both amounts are base units, so SOL's decimals cancel against the 1 SOL quoted.
    const out = new Decimal(viaSol.outAmount)
      .dividedBy(ONE_SOL.toString())
      .times(sol.outAmount)
      .dividedBy(10 ** USDC_DECIMALS);
    return {
      bucketUsd,
      lossPct: lossPct(out, bucketUsd),
      method: 'jupiter_quote_via_sol',
      observedAt: viaSol.observedAt.toISOString(),
    };
  }

  async function cached(target: ExitTarget, bucketUsd: number, key: string) {
    // A cache that cannot be reached costs a quote, never the answer.
    const stored = await store.read(key).catch(() => null);
    if (stored !== null) return JSON.parse(stored) as ExitEstimate;
    const fresh = await quote(target, bucketUsd);
    // A missing quote is not kept, so the next request tries again.
    if (fresh) await store.write(key, JSON.stringify(fresh), QUOTE_TTL_MS).catch(() => undefined);
    return fresh;
  }

  /** One quote per mint and size bucket a minute, shared by callers waiting for it. */
  function estimate(target: ExitTarget, sizeUsd: string): Promise<ExitEstimate | null> {
    const bucketUsd = sizeBucketUsd(Number(sizeUsd));
    const key = `${target.mint}:${String(bucketUsd)}`;
    const running = pending.get(key);
    if (running) return running;
    const request = cached(target, bucketUsd, key).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  }

  return {
    estimate,

    /**
     * The largest size bucket that loses at most 3 %, by binary search (4 quotes at most).
     * "0" when even the smallest loses more; null when a quote is missing.
     */
    async maxSizeUsd(target: ExitTarget): Promise<string | null> {
      let low = 0;
      let high = EXIT_SIZE_BUCKETS_USD.length - 1;
      let best = 0;
      while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const size = EXIT_SIZE_BUCKETS_USD[middle] ?? 0;
        const result = await estimate(target, String(size));
        if (!result) return null;
        if (result.lossPct <= MAX_LOSS_PCT) {
          best = size;
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }
      return String(best);
    },
  };
}

export type ExitQuotes = ReturnType<typeof createExitQuotes>;
