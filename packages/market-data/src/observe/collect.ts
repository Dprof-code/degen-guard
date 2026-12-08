import type { TokenObservationSet } from '@degenguard/shared';
import type { SolanaRpc } from '@degenguard/solana';
import type { CgPool } from '@degenguard/validation';
import { Decimal } from 'decimal.js';

import type { CoinGeckoClient, ProviderResult } from '../coingecko/client.js';
import type { JupiterClient } from '../jupiter/client.js';
import { buildObservationSet, type Fetched, type Sources } from './build.js';
import { toDecimal } from './observed.js';
import { selectPrimaryPool, USDC_MINT } from './primary-pool.js';

export type Providers = {
  coinGecko: CoinGeckoClient;
  /** null when no key is configured: those inputs are then missing. */
  solana: SolanaRpc | null;
  jupiter: JupiterClient | null;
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

export async function collectObservations(
  providers: Providers,
  request: CollectRequest,
  now: () => Date = () => new Date(),
): Promise<Collected> {
  const { coinGecko, solana, jupiter } = providers;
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
  const quoteRequest = Promise.all([tokenRequest, rpcRequest]).then(([token, rpc]) => {
    const units = sellAmount(
      positionSizeUsd,
      primary.pool.attributes.base_token_price_usd,
      rpc?.decimals ?? (token.ok ? token.data.data.attributes.decimals : null),
    );
    if (!jupiter || units === null || mint === USDC_MINT) return null;
    return jupiter.sellQuote(mint, USDC_MINT, units);
  });

  const [token, mintSecurity, quote, info, detail, candles, trades, topHolders, holdersChart] =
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
    exit: { sizeUsd: positionSizeUsd, quote },
    liquidityHistory: request.liquidityHistory,
  };

  const set = buildObservationSet(mint, sources, now());
  if (!set) return { outcome: 'not_supported' };

  const used = (provider: string, endpoint: string, at: Date | undefined) =>
    at ? [{ provider, endpoint, observedAt: at.toISOString() }] : [];

  return {
    outcome: 'ok',
    set,
    sources,
    used: [
      ...used('coingecko', 'token_pools', listing.observedAt),
      ...used('coingecko', 'token', sources.token?.at),
      ...used('coingecko', 'token_info', sources.info?.at),
      ...used('coingecko', 'pool', sources.pool?.at),
      ...used('coingecko', 'ohlcv', sources.candles?.at),
      ...used('coingecko', 'trades', sources.trades?.at),
      ...used('coingecko', 'top_holders', sources.topHolders?.at),
      ...used('coingecko', 'holders_chart', sources.holdersChart?.at),
      ...used('solana_rpc', 'getAccountInfo', mintSecurity?.observedAt),
      ...used('jupiter', 'quote', quote?.observedAt),
    ],
  };
}
