import { EXIT_SIZE_BUCKETS_USD } from '../jupiter/quote-cache.js';
import { sellAmount, type Providers } from '../observe/collect.js';
import { selectPrimaryPool, topPools, USDC_MINT } from '../observe/primary-pool.js';
import { recordingTicks, type RecordTask } from './schedule.js';

export type RecordedToken =
  | { outcome: 'ok'; primaryPool: string; pools: string[] }
  | { outcome: 'not_supported' | 'unavailable' };

export type RecorderClock = {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

const systemRecorderClock: RecorderClock = {
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Polls the providers for one token on the T1 schedule. It only makes the calls:
 * saving the responses is the job of the `fetch` the providers were built with.
 */
export async function recordToken(
  providers: Providers,
  request: { mint: string; minutes: number },
  clock: RecorderClock = systemRecorderClock,
): Promise<RecordedToken> {
  const { coinGecko, solana, jupiter } = providers;
  const { mint, minutes } = request;

  const listing = await coinGecko.tokenPools(mint);
  if (!listing.ok) {
    return { outcome: listing.reason === 'not_found' ? 'not_supported' : 'unavailable' };
  }
  const primary = selectPrimaryPool(mint, listing.data.data);
  if (!primary) return { outcome: 'not_supported' };
  const primaryPool = primary.pool.attributes.address;
  const pools = [
    ...new Set([primaryPool, ...topPools(listing.data.data).map((p) => p.attributes.address)]),
  ];

  // Needed to turn a dollar size into token units; refreshed as responses arrive.
  let priceUsd = primary.pool.attributes.base_token_price_usd;
  let decimals: number | null = null;
  const quotes: Promise<unknown>[] = [];

  const work: Record<RecordTask, () => Promise<unknown>> = {
    pools: async () => {
      const result = await coinGecko.poolsMulti(pools);
      if (!result.ok) return;
      const pool = result.data.data.find((p) => p.attributes.address === primaryPool);
      priceUsd = pool?.attributes.base_token_price_usd ?? priceUsd;
    },
    candles: () => coinGecko.candles5m(primaryPool, { limit: 36 }),
    trades: () => coinGecko.trades(primaryPool),
    security: async () => {
      const [token, , security] = await Promise.all([
        coinGecko.token(mint),
        coinGecko.tokenInfo(mint),
        solana?.getMintSecurity(mint) ?? null,
      ]);
      decimals =
        security?.decimals ?? (token.ok ? token.data.data.attributes.decimals : null) ?? decimals;
    },
    holders: () => Promise.all([coinGecko.topHolders(mint), coinGecko.holdersChart(mint, '7')]),
    // Not awaited: the quote rate limit must not delay the next pool refresh.
    quotes: () => {
      if (jupiter && mint !== USDC_MINT) {
        for (const size of EXIT_SIZE_BUCKETS_USD) {
          const units = sellAmount(String(size), priceUsd, decimals);
          if (units !== null) quotes.push(jupiter.sellQuote(mint, USDC_MINT, units));
        }
      }
      return Promise.resolve();
    },
  };

  const startedAt = clock.now();
  for (const tick of recordingTicks(minutes)) {
    const wait = startedAt + tick.atS * 1000 - clock.now();
    if (wait > 0) await clock.sleep(wait);

    // Price and decimals first, so the quotes of this tick can use them.
    const first = tick.tasks.filter((task) => task === 'pools' || task === 'security');
    const rest = tick.tasks.filter((task) => task !== 'pools' && task !== 'security');
    await Promise.all(first.map((task) => work[task]()));
    await Promise.all(rest.map((task) => work[task]()));
    if (tick.atS === 0) await coinGecko.pool(primaryPool);
  }

  await Promise.all(quotes);
  return { outcome: 'ok', primaryPool, pools };
}
