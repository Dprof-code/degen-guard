import type { TokenObservationSet } from '@degenguard/shared';
import type { SolanaRpc } from '@degenguard/solana';
import type { CgPool } from '@degenguard/validation';

import type { CoinGeckoClient, ProviderResult } from '../coingecko/client.js';
import { type ExitQuotes } from '../jupiter/exit-quotes.js';
import { buildObservationSet, type Fetched, type Sources } from './build.js';
import { selectPrimaryPool } from './primary-pool.js';

export type Providers = {
  coinGecko: CoinGeckoClient;
  /** null when no key is configured: those inputs are then missing. */
  solana: SolanaRpc | null;
  exitQuotes: ExitQuotes | null;
};

export type SourceRef = { provider: string; endpoint: string; observedAt: string };

export type Collected =
  | { outcome: 'ok'; set: TokenObservationSet; sources: Sources; used: SourceRef[] }
  | { outcome: 'not_supported' }
  | { outcome: 'unavailable' };

export type CollectRequest = {
  mint: string;
  positionSizeUsd: string;
  liquidityHistory: Sources['liquidityHistory'];
};

const fetched = <T, U = T>(
  result: ProviderResult<T>,
  pick: (data: T) => U = (data) => data as unknown as U,
): Fetched<U> => (result.ok ? { data: pick(result.data), at: result.observedAt } : null);

export async function collectObservations(
  providers: Providers,
  request: CollectRequest,
  now: () => Date = () => new Date(),
): Promise<Collected> {
  const { coinGecko, solana, exitQuotes } = providers;
  const { mint, positionSizeUsd } = request;

  // Pools come first: without one the token is not supported and nothing else is worth fetching.
  const listing = await coinGecko.tokenPools(mint);
  if (!listing.ok) {
    return { outcome: listing.reason === 'not_found' ? 'not_supported' : 'unavailable' };
  }
  const pools: CgPool[] = listing.data.data;
  const primary = selectPrimaryPool(mint, pools);
  if (!primary) return { outcome: 'not_supported' };
  const address = primary.pool.attributes.address;

  const tokenRequest = coinGecko.token(mint);
  const rpcRequest = solana?.getMintSecurity(mint) ?? Promise.resolve(null);
  const quoteRequest = Promise.all([tokenRequest, rpcRequest]).then(async ([token, rpc]) => {
    const target = {
      mint,
      priceUsd: primary.pool.attributes.base_token_price_usd ?? null,
      decimals: rpc?.decimals ?? (token.ok ? (token.data.data.attributes.decimals ?? null) : null),
    };
    return quoteExit(exitQuotes, target, positionSizeUsd);
  });

  const [token, mintSecurity, exit, info, detail, candles, trades, topHolders, holdersChart] =
    await Promise.all([
      tokenRequest,
      rpcRequest,
      quoteRequest,
      coinGecko.tokenInfo(mint),
      coinGecko.pool(address),
      coinGecko.candles5m(address, { limit: 36 }),
      coinGecko.trades(address),
      coinGecko.topHolders(mint),
      coinGecko.holdersChart(mint, '7'),
    ]);

  const sources: Sources = {
    token: fetched(token),
    info: fetched(info),
    pools: { data: pools, at: listing.observedAt },
    pool: fetched(detail, (body) => body.data),
    candles: fetched(candles),
    trades: fetched(trades),
    topHolders: fetched(topHolders),
    holdersChart: fetched(holdersChart),
    mintSecurity,
    exit: { sizeUsd: positionSizeUsd, ...exit },
    liquidityHistory: request.liquidityHistory,
  };

  const set = buildObservationSet(mint, sources, now());
  if (!set) return { outcome: 'not_supported' };

  return { outcome: 'ok', set, sources, used: sourceRefs(sources) };
}

/** A sell quote at the requested size, and the largest size that stays under the loss limit. */
export async function quoteExit(
  exitQuotes: ExitQuotes | null,
  target: { mint: string; priceUsd: string | null; decimals: number | null },
  sizeUsd: string,
) {
  if (!exitQuotes) return { estimate: null, maxSizeUsd: null };
  const estimate = await exitQuotes.estimate(target, sizeUsd);
  return { estimate, maxSizeUsd: estimate ? await exitQuotes.maxSizeUsd(target) : null };
}

/** Which responses a set of sources holds, and when each was fetched. */
export function sourceRefs(sources: Sources): SourceRef[] {
  const used = (provider: string, endpoint: string, at: Date | undefined) =>
    at ? [{ provider, endpoint, observedAt: at.toISOString() }] : [];
  const { exit } = sources;
  return [
    ...used('coingecko', 'token_pools', sources.pools.at),
    ...used('coingecko', 'token', sources.token?.at),
    ...used('coingecko', 'token_info', sources.info?.at),
    ...used('coingecko', 'pool', sources.pool?.at),
    ...used('coingecko', 'ohlcv', sources.candles?.at),
    ...used('coingecko', 'trades', sources.trades?.at),
    ...used('coingecko', 'top_holders', sources.topHolders?.at),
    ...used('coingecko', 'holders_chart', sources.holdersChart?.at),
    ...used('solana_rpc', 'getAccountInfo', sources.mintSecurity?.observedAt),
    ...used('jupiter', 'quote', exit.estimate ? new Date(exit.estimate.observedAt) : undefined),
  ];
}
