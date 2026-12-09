import type { SolanaRpc } from '@degenguard/solana';

import type { CoinGeckoClient } from '../coingecko/client.js';
import type { JupiterClient } from '../jupiter/client.js';
import { sellAmount } from '../jupiter/exit-quotes.js';
import { EXIT_SIZE_BUCKETS_USD } from '../jupiter/size-buckets.js';
import { selectPrimaryPool, topPools, USDC_MINT } from '../observe/primary-pool.js';
import { recordingTicks, type RecordTask } from './schedule.js';

export type RecorderProviders = {
  coinGecko: CoinGeckoClient;
  solana: SolanaRpc | null;
  jupiter: JupiterClient | null;
};

export type RecordedToken =
  | {
      outcome: 'ok';
      primaryPool: string;
      pools: string[];
      /** Pool refreshes that never happened because the process fell behind. */
      missedPolls: number;
    }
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
  providers: RecorderProviders,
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

  await coinGecko.pool(primaryPool);

  const startedAt = clock.now();
  const ticks = recordingTicks(minutes);
  const due = new Set<RecordTask>();
  let missedPolls = 0;
  for (const [index, tick] of ticks.entries()) {
    const wait = startedAt + tick.atS * 1000 - clock.now();
    if (wait > 0) await clock.sleep(wait);

    for (const task of tick.tasks) due.add(task);
    // Behind schedule (a slow provider, a sleeping computer): a missed reading cannot be
    // taken later, so what is overdue runs once instead of all at the same moment.
    const next = ticks[index + 1];
    if (next && clock.now() >= startedAt + next.atS * 1000) {
      missedPolls += 1;
      continue;
    }

    // Price and decimals first, so the quotes of this tick can use them.
    const tasks = [...due];
    due.clear();
    const first = tasks.filter((task) => task === 'pools' || task === 'security');
    const rest = tasks.filter((task) => task !== 'pools' && task !== 'security');
    await Promise.all(first.map((task) => work[task]()));
    await Promise.all(rest.map((task) => work[task]()));
  }

  await Promise.all(quotes);
  return { outcome: 'ok', primaryPool, pools, missedPolls };
}
