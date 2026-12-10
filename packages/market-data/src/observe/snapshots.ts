import { Prisma, type PrismaClient } from '@degenguard/database';
import { isSimulatedMint, type TokenObservationSet } from '@degenguard/shared';

import type { Sources } from './build.js';
import { amount, toDecimal, toNumber } from './observed.js';
import { idAddress, topPools } from './primary-pool.js';

export const LIQUIDITY_HISTORY_MS = 6 * 3_600_000;

/** Absurd values from spam tokens become missing instead of overflowing a column. */
export function fits(value: string | number | null | undefined, integerDigits: number) {
  const parsed = toDecimal(value);
  return parsed?.abs().lessThan(`1e${String(integerDigits)}`) ? parsed.toFixed() : null;
}
const usd = (value: string | null | undefined) => fits(value, 18);
const percent = (value: string | number | null | undefined) => fits(value, 3);
const price = (value: string | null | undefined) => fits(value, 20);
const json = (value: unknown) =>
  value === null || value === undefined ? Prisma.JsonNull : (value as Prisma.InputJsonValue);

export async function readLiquidityHistory(prisma: PrismaClient, mint: string, now: Date) {
  const isSimulated = isSimulatedMint(mint);
  const rows = await prisma.tokenSnapshot.findMany({
    where: {
      token: { mint },
      isSimulated,
      observedAt: { gte: new Date(now.getTime() - LIQUIDITY_HISTORY_MS) },
      liquidityUsdTotal: { not: null },
    },
    orderBy: { observedAt: 'asc' },
    select: { observedAt: true, liquidityUsdTotal: true },
  });
  return rows.map((row) => ({
    at: row.observedAt.toISOString(),
    liquidityUsd: String(row.liquidityUsdTotal),
  }));
}

export type PersistPiece = 'pools' | 'token' | 'security' | 'candles' | 'holders' | 'exit';
export const ALL_PIECES: ReadonlySet<PersistPiece> = new Set([
  'pools',
  'token',
  'security',
  'candles',
  'holders',
  'exit',
]);

/** The rows one refresh wrote, so a score can say what it was computed from. */
export type SnapshotRefs = {
  poolSnapshotId?: string;
  tokenSnapshotId?: string;
  securitySnapshotIds?: string[];
  holderSnapshotId?: string;
  exitQuoteId?: string;
};

/** Writes one refresh of one token. Everything lands, or nothing does. */
export function persistObservations(
  prisma: PrismaClient,
  set: TokenObservationSet,
  sources: Sources,
  /** The pieces to write; a refresh of one kind leaves the others, which did not change. */
  only: ReadonlySet<PersistPiece> = ALL_PIECES,
) {
  const { mint, primaryPool, isSimulated } = set;
  // Replayed data is labelled as such in every row it makes (invariant 9).
  const fromCoinGecko = isSimulated ? ('replay' as const) : ('coingecko' as const);
  const fromRpc = isSimulated ? ('replay' as const) : ('solana_rpc' as const);
  const fromJupiter = isSimulated ? ('replay' as const) : ('jupiter' as const);
  const poolsAt = sources.pools.at;
  const info = sources.info?.data.data.attributes;
  const detail = sources.pool?.data.attributes;

  return prisma.$transaction(async (tx) => {
    const identity = {
      symbol: set.token.symbol ?? undefined,
      name: set.token.name ?? undefined,
      decimals: set.token.decimals ?? undefined,
      program: set.token.program ?? undefined,
      imageUrl: set.token.imageUrl ?? undefined,
    };
    const token = await tx.token.upsert({
      where: { mint },
      create: { mint, ...identity, source: fromCoinGecko, observedAt: poolsAt, isSimulated },
      update: { ...identity, observedAt: poolsAt },
    });
    const tokenId = token.id;
    const refs: SnapshotRefs = {};

    // Only pools where this token is the base side: their prices are this token's.
    const own = sources.pools.data.filter(
      (pool) => idAddress(pool.relationships.base_token) === mint,
    );
    const kept = new Map(topPools(own).map((pool) => [pool.attributes.address, pool]));
    const primaryEntry = own.find((pool) => pool.attributes.address === primaryPool.address);
    if (primaryEntry) kept.set(primaryPool.address, primaryEntry);

    let primaryPoolId: string | undefined;
    for (const [address, pool] of kept) {
      const isPrimary = address === primaryPool.address;
      const attributes = (isPrimary ? detail : undefined) ?? pool.attributes;
      const meta = {
        dexId: idAddress(pool.relationships.dex),
        quoteMint: idAddress(pool.relationships.quote_token),
        createdAtOnchain: pool.attributes.pool_created_at,
        observedAt: poolsAt,
        ...(isPrimary ? { dexType: set.primaryPoolDexType.value ?? 'unknown' } : {}),
      } as const;
      const row = await tx.pool.upsert({
        where: { address },
        create: { address, tokenId, source: fromCoinGecko, isSimulated, ...meta },
        update: meta,
      });
      if (isPrimary) primaryPoolId = row.id;

      if (!only.has('pools')) continue;
      const full = isPrimary ? detail : undefined;
      const snapshot = await tx.poolSnapshot.create({
        data: {
          poolId: row.id,
          observedAt: (isPrimary ? sources.pool?.at : undefined) ?? poolsAt,
          priceUsd: price(attributes.base_token_price_usd),
          reserveUsd: usd(attributes.reserve_in_usd),
          quoteLiquidityUsd: usd(full?.quote_token_liquidity_usd),
          volumeJson: json({
            total: attributes.volume_usd,
            ...(full ? { buy: full.buy_volume_usd, sell: full.sell_volume_usd } : {}),
          }),
          txnsJson: json(attributes.transactions),
          priceChangeJson: json(attributes.price_change_percentage),
          lockedLiquidityPct: percent(full?.locked_liquidity_percentage),
          source: fromCoinGecko,
          isSimulated,
        },
      });
      if (isPrimary) refs.poolSnapshotId = snapshot.id;
    }

    // Liquidity history is read from token snapshots, so they follow every pool refresh.
    if (only.has('token') || only.has('pools')) {
      const tokenSnapshot = await tx.tokenSnapshot.create({
        data: {
          tokenId,
          observedAt: poolsAt,
          liquidityUsdTotal: usd(set.liquidityUsd.value),
          fdvUsd: usd(set.fdvUsd.value),
          marketCapUsd: usd(amount(sources.token?.data.data.attributes.market_cap_usd)),
          holderCount: fits(set.holderCount.value, 9) === null ? null : set.holderCount.value,
          distributionJson: json(set.holderDistribution.value),
          gtScore: percent(set.gtScore.value),
          gtDetailsJson: json(set.gtScoreDetails.value),
          launchpadJson: json(set.launchpad.value),
          source: fromCoinGecko,
          isSimulated,
        },
      });

      refs.tokenSnapshotId = tokenSnapshot.id;
    }

    const security: Prisma.TokenSecuritySnapshotCreateManyInput[] = [];
    const rpc = sources.mintSecurity;
    if (rpc) {
      security.push({
        tokenId,
        observedAt: rpc.observedAt,
        mintAuthority: rpc.mintAuthority,
        freezeAuthority: rpc.freezeAuthority,
        extensionsJson: json(rpc.token2022),
        source: fromRpc,
        isSimulated,
      });
    }
    if (info && sources.info) {
      const reported = (value: string | null) =>
        value === 'yes' ? 'active' : value === 'no' ? 'revoked' : 'unknown';
      security.push({
        tokenId,
        observedAt: sources.info.at,
        mintAuthority: reported(info.mint_authority),
        freezeAuthority: reported(info.freeze_authority),
        isHoneypot: set.isHoneypot.value,
        source: fromCoinGecko,
        isSimulated,
      });
    }
    if (only.has('security') && security.length > 0) {
      const rows = await tx.tokenSecuritySnapshot.createManyAndReturn({ data: security });
      refs.securitySnapshotIds = rows.map((row) => row.id);
    }

    const candles = set.candles5m.value ?? [];
    if (only.has('candles') && primaryPoolId && candles.length > 0 && sources.candles) {
      const poolId = primaryPoolId;
      const observedAt = sources.candles.at;
      const times = candles.map((candle) => new Date(candle.ts));
      // The newest candle is still forming, so it is replaced rather than skipped.
      await tx.ohlcvCandle.deleteMany({ where: { poolId, timeframe: '5m', ts: { in: times } } });
      await tx.ohlcvCandle.createMany({
        data: candles.flatMap((candle) => {
          const values = [candle.open, candle.high, candle.low, candle.close].map(price);
          const [open, high, low, close] = values;
          if (!open || !high || !low || !close) return [];
          return [
            {
              poolId,
              timeframe: '5m',
              ts: new Date(candle.ts),
              open,
              high,
              low,
              close,
              volumeUsd: usd(candle.volumeUsd),
              observedAt,
              source: fromCoinGecko,
              isSimulated,
            },
          ];
        }),
      });
    }

    const holdersAt = set.topHolders.observedAt ?? set.holderCountSeries.observedAt;
    if (only.has('holders') && holdersAt && (set.topHolders.value ?? set.holderCountSeries.value)) {
      const holders = await tx.holderSnapshot.create({
        data: {
          tokenId,
          observedAt: new Date(holdersAt),
          holdersJson: json(set.topHolders.value),
          holderCountSeriesJson: json(set.holderCountSeries.value),
          source: fromCoinGecko,
          isSimulated,
        },
      });
      refs.holderSnapshotId = holders.id;
    }

    const quote = set.exitQuote.value;
    if (only.has('exit') && quote && set.exitQuote.observedAt) {
      const stored = await tx.exitQuote.create({
        data: {
          tokenId,
          sizeUsd: quote.sizeUsd,
          method: quote.method,
          lossPct: percent(toNumber(String(quote.lossPct))),
          outUsd: usd(quote.outUsd),
          observedAt: new Date(set.exitQuote.observedAt),
          source: fromJupiter,
          isSimulated,
        },
      });
      refs.exitQuoteId = stored.id;
    }

    return { tokenId, refs };
  });
}
