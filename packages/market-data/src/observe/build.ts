import {
  isSimulatedMint,
  safeImageUrl,
  type Observed,
  type TokenObservationSet,
  type Trade,
} from '@degenguard/shared';
import type { MintSecurity } from '@degenguard/solana';
import type {
  CgPool,
  CgPoolDetail,
  cgHoldersChartResponse,
  cgOhlcvResponse,
  cgTokenInfoResponse,
  cgTokenResponse,
  cgTopHoldersResponse,
  cgTradesResponse,
} from '@degenguard/validation';
import { Decimal } from 'decimal.js';
import type { z } from 'zod';

import { resolveAuthority } from '../authority.js';
import type { ExitEstimate } from '../jupiter/exit-quotes.js';
import { amount, createObserver, FRESHNESS_S, sum, toDecimal, toNumber } from './observed.js';
import { dexType, idAddress, selectPrimaryPool, topPools, USDC_MINT } from './primary-pool.js';

/** A response and when it was fetched; null when the request failed. */
export type Fetched<T> = { data: T; at: Date } | null;

export type Sources = {
  token: Fetched<z.output<typeof cgTokenResponse>>;
  info: Fetched<z.output<typeof cgTokenInfoResponse>>;
  pools: { data: CgPool[]; at: Date };
  pool: Fetched<CgPoolDetail>;
  candles: Fetched<z.output<typeof cgOhlcvResponse>>;
  trades: Fetched<z.output<typeof cgTradesResponse>>;
  topHolders: Fetched<z.output<typeof cgTopHoldersResponse>>;
  holdersChart: Fetched<z.output<typeof cgHoldersChartResponse>>;
  mintSecurity: MintSecurity | null;
  exit: { sizeUsd: string; estimate: ExitEstimate | null; maxSizeUsd: string | null };
  /** Our own earlier liquidity totals, oldest first. */
  liquidityHistory: { at: string; liquidityUsd: string }[];
};

const CANDLE_COUNT = 36;

const parseDate = (value: string | null | undefined) => {
  const ms = Date.parse(value ?? '');
  return Number.isNaN(ms) ? null : new Date(ms);
};

const honeypot = (value: boolean | string | null | undefined) => {
  if (value === true || value === 'yes') return true;
  return value === false || value === 'no' ? false : null;
};

/** The primary pool must exist: without one the token is not supported. */
export function buildObservationSet(
  mint: string,
  sources: Sources,
  asOf: Date,
): TokenObservationSet | null {
  const selected = selectPrimaryPool(mint, sources.pools.data);
  if (!selected) return null;
  const { observe, missing } = createObserver(asOf);

  const top = topPools(sources.pools.data);
  // The detail response is richer; the list entry is the same pool with fewer fields.
  const detail = sources.pool?.data.attributes ?? null;
  const listed = selected.pool.attributes;
  const market = detail ?? listed;
  const marketAt = sources.pool?.at ?? sources.pools.at;
  const token = sources.token?.data.data.attributes ?? null;
  const info = sources.info?.data.data.attributes ?? null;
  const rpc = sources.mintSecurity;
  const dexId = idAddress(selected.pool.relationships.dex);
  const createdAt = parseDate(listed.pool_created_at);

  const cg = <T>(value: T | null | undefined, at: Date | null, freshForS: number) =>
    observe(value, { source: 'coingecko', at, freshForS });
  const live = <T>(value: T | null | undefined) => cg(value, marketAt, FRESHNESS_S.market);

  const total = (values: (string | null | undefined)[], freshForS: number) => {
    const { total: value, partial } = sum(values);
    return observe(value, {
      source: 'coingecko',
      at: sources.pools.at,
      freshForS,
      ...(partial && value !== null
        ? { estimated: true, note: 'Some pools did not report this' }
        : {}),
    });
  };
  const volume = (window: 'h1' | 'h6' | 'h24') =>
    total(
      top.map((pool) => pool.attributes.volume_usd?.[window]),
      FRESHNESS_S.market,
    );

  const quoteLiquidity = (() => {
    const reported = amount(detail?.quote_token_liquidity_usd);
    if (reported !== null) return live(reported);
    const half = toDecimal(market.reserve_in_usd)?.dividedBy(2).toFixed() ?? null;
    return observe(half, {
      source: 'derived',
      at: marketAt,
      freshForS: FRESHNESS_S.market,
      estimated: true,
      note: 'Estimated as half the pool reserve',
    });
  })();

  const authorityOf = (field: 'mintAuthority' | 'freezeAuthority') => {
    const reported =
      (field === 'mintAuthority' ? info?.mint_authority : info?.freeze_authority) ?? null;
    return resolveAuthority(rpc?.[field] ?? null, reported);
  };
  const observeAuthority = (field: 'mintAuthority' | 'freezeAuthority') => {
    const { status, source } = authorityOf(field);
    const at = source === 'solana_rpc' ? rpc?.observedAt : sources.info?.at;
    return observe(status === 'unknown' ? null : status, {
      source: source ?? 'solana_rpc',
      at: at ?? (rpc || sources.info ? asOf : null),
      freshForS: FRESHNESS_S.security,
      ...(source === 'coingecko' ? { note: 'Not verified onchain' } : {}),
    });
  };

  const holdersAt = sources.info && (parseDate(info?.holders?.last_updated) ?? sources.info.at);
  const holders = sources.topHolders?.data.data.attributes ?? null;
  const holdersListAt =
    sources.topHolders && (parseDate(holders?.last_updated_at) ?? sources.topHolders.at);

  const trades: Trade[] | null =
    sources.trades?.data.data.flatMap(({ attributes }) => {
      const at = parseDate(attributes.block_timestamp);
      const { kind } = attributes;
      if (!at || (kind !== 'buy' && kind !== 'sell')) return [];
      return [
        {
          at: at.toISOString(),
          kind,
          volumeUsd: amount(attributes.volume_in_usd),
          wallet: attributes.tx_from_address,
        },
      ];
    }) ?? null;

  const candles =
    sources.candles?.data.data.attributes.ohlcv_list
      .map(([ts, open, high, low, close, volumeUsd]) => ({
        ts: new Date(ts * 1000).toISOString(),
        open: new Decimal(open).toFixed(),
        high: new Decimal(high).toFixed(),
        low: new Decimal(low).toFixed(),
        close: new Decimal(close).toFixed(),
        volumeUsd: amount(volumeUsd),
      }))
      .sort((a, b) => a.ts.localeCompare(b.ts))
      .slice(-CANDLE_COUNT) ?? null;

  const exitQuote = ((): TokenObservationSet['exitQuote'] => {
    const { estimate, sizeUsd, maxSizeUsd } = sources.exit;
    if (mint === USDC_MINT) return missing('jupiter', 'Quotes are priced in this token');
    if (!estimate) return missing('jupiter', 'No quote available');
    // The loss of the quoted bucket, applied to the size that was asked about.
    const out = new Decimal(sizeUsd).times(new Decimal(1).minus(estimate.lossPct / 100));
    return observe(
      {
        sizeUsd,
        outUsd: out.toFixed(2),
        lossPct: estimate.lossPct,
        method: estimate.method,
        maxSizeForLossPct3: maxSizeUsd,
      },
      { source: 'jupiter', at: new Date(estimate.observedAt), freshForS: FRESHNESS_S.exitQuote },
    );
  })();

  const history = sources.liquidityHistory;
  const liquiditySeries: Observed<typeof history> =
    history.length === 0
      ? missing('derived', 'No history yet')
      : {
          value: history,
          status: 'observed',
          source: 'derived',
          observedAt: history.at(-1)?.at ?? null,
          ingestedAt: asOf.toISOString(),
        };

  const launch = info?.launchpad_details ?? token?.launchpad_details;

  return {
    mint,
    asOf: asOf.toISOString(),
    isSimulated: isSimulatedMint(mint),
    token: {
      symbol: token?.symbol ?? info?.symbol ?? null,
      name: token?.name ?? info?.name ?? null,
      decimals: rpc?.decimals ?? token?.decimals ?? info?.decimals ?? null,
      imageUrl: safeImageUrl(info?.image_url),
      program: rpc?.program ?? null,
    },
    primaryPool: {
      address: listed.address,
      dexId,
      quoteMint: selected.quoteMint,
      quoteSymbol: selected.quoteSymbol,
      createdAt: createdAt?.toISOString() ?? null,
    },
    priceUsd: live(amount(market.base_token_price_usd ?? token?.price_usd)),
    priceChange: {
      m15: live(toNumber(market.price_change_percentage?.m15)),
      h1: live(toNumber(market.price_change_percentage?.h1)),
      h6: live(toNumber(market.price_change_percentage?.h6)),
      h24: live(toNumber(market.price_change_percentage?.h24)),
    },
    volumeUsd: { h1: volume('h1'), h6: volume('h6'), h24: volume('h24') },
    buyVolumeUsd: {
      h1: live(amount(detail?.buy_volume_usd?.h1)),
      h24: live(amount(detail?.buy_volume_usd?.h24)),
    },
    sellVolumeUsd: {
      h1: live(amount(detail?.sell_volume_usd?.h1)),
      h24: live(amount(detail?.sell_volume_usd?.h24)),
    },
    txns: {
      h1: live(market.transactions?.h1),
      h6: live(market.transactions?.h6),
      h24: live(market.transactions?.h24),
    },
    liquidityUsd: total(
      top.map((pool) => pool.attributes.reserve_in_usd),
      FRESHNESS_S.market,
    ),
    primaryPoolQuoteLiquidityUsd: quoteLiquidity,
    liquiditySeries,
    lockedLiquidityPct: cg(
      amount(detail?.locked_liquidity_percentage),
      sources.pool?.at ?? null,
      FRESHNESS_S.lockedLiquidity,
    ),
    fdvUsd: cg(
      amount(token?.fdv_usd ?? market.fdv_usd),
      sources.token?.at ?? marketAt,
      FRESHNESS_S.fdv,
    ),
    poolCreatedAt: cg(createdAt?.toISOString(), sources.pools.at, FRESHNESS_S.poolMeta),
    poolCount: cg(sources.pools.data.length, sources.pools.at, FRESHNESS_S.poolMeta),
    candles5m: cg(
      candles?.length ? candles : null,
      sources.candles?.at ?? null,
      FRESHNESS_S.candles,
    ),
    trades: cg(trades, sources.trades?.at ?? null, FRESHNESS_S.trades),
    mintAuthority: observeAuthority('mintAuthority'),
    freezeAuthority: observeAuthority('freezeAuthority'),
    isHoneypot: cg(honeypot(info?.is_honeypot), sources.info?.at ?? null, FRESHNESS_S.security),
    token2022Extensions: observe(
      rpc && {
        permanentDelegate: rpc.token2022?.permanentDelegate ?? false,
        transferHook: rpc.token2022?.transferHook ?? false,
        transferFeeBps: rpc.token2022?.transferFeeBps ?? null,
      },
      { source: 'solana_rpc', at: rpc?.observedAt ?? null, freshForS: FRESHNESS_S.security },
    ),
    holderCount: cg(info?.holders?.count, holdersAt, FRESHNESS_S.holders),
    holderDistribution: cg(distribution(info), holdersAt, FRESHNESS_S.holders),
    topHolders: cg(
      holders?.holders.map((holder) => ({
        address: holder.address,
        percentage: amount(holder.percentage),
        label: holder.label ?? null,
      })),
      holdersListAt,
      FRESHNESS_S.holders,
    ),
    holderCountSeries: cg(
      sources.holdersChart?.data.data.attributes.token_holders_list.flatMap(([at, count]) => {
        const value = toNumber(count);
        return value === null ? [] : [{ at, count: value }];
      }),
      sources.holdersChart?.at ?? null,
      FRESHNESS_S.holderSeries,
    ),
    launchpad: cg(
      info && {
        isLaunchpad: Boolean(launch),
        completed: launch?.completed ?? null,
        graduationPct: launch?.graduation_percentage ?? null,
      },
      sources.info?.at ?? null,
      FRESHNESS_S.launchpad,
    ),
    gtScore: cg(info?.gt_score, sources.info?.at ?? null, FRESHNESS_S.security),
    gtScoreDetails: cg(info?.gt_score_details, sources.info?.at ?? null, FRESHNESS_S.security),
    exitQuote,
    primaryPoolFeePct: cg(
      amount(detail?.pool_fee_percentage),
      sources.pool?.at ?? null,
      FRESHNESS_S.poolMeta,
    ),
    primaryPoolDexType: observe(dexType(dexId), {
      source: 'derived',
      at: sources.pools.at,
      freshForS: FRESHNESS_S.poolMeta,
    }),
    disagreements: (['mintAuthority', 'freezeAuthority'] as const).filter(
      (field) => authorityOf(field).disagreement,
    ),
  };
}

/** Bucket names differ by chain, so whatever is reported is kept. */
function distribution(info: z.output<typeof cgTokenInfoResponse>['data']['attributes'] | null) {
  const entries = Object.entries(info?.holders?.distribution_percentage ?? {}).flatMap(
    ([bucket, value]) => {
      const share = amount(value);
      return share === null ? [] : [[bucket, share] as const];
    },
  );
  return entries.length === 0 ? null : Object.fromEntries(entries);
}
