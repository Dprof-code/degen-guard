import { governorPolicy, idAddress } from '@degenguard/market-data';
import type { CandidateRef, SweepPool } from '@degenguard/database';
import {
  DISCOVERY,
  DISCOVERY_JOBS,
  type CandidateSource,
  type GovernorMode,
} from '@degenguard/shared';
import type { CgPool } from '@degenguard/validation';

const QUOTE_MINTS = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
]);

const decimal = (value: string | null | undefined): string | null => {
  if (value === null || value === undefined || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? value : null;
};

const liquidity = (pool: SweepPool) => Number(pool.liquidityUsd ?? -1);

/** "SYM / SOL" gives SYM. */
const symbolOf = (name: string | null) => name?.split('/')[0]?.trim() || null;

/**
 * Turns a sweep's pools into one row per token: the deepest pool wins. Pools whose base
 * side is SOL or a stablecoin are left out, since those are the quote, not a discovery.
 */
export function toSweepPools(pools: CgPool[]): SweepPool[] {
  const best = new Map<string, SweepPool>();
  for (const pool of pools) {
    const mint = idAddress(pool.relationships.base_token);
    if (!mint || QUOTE_MINTS.has(mint)) continue;
    const created = Date.parse(pool.attributes.pool_created_at ?? '');
    const row: SweepPool = {
      poolAddress: pool.attributes.address,
      mint,
      symbol: symbolOf(pool.attributes.name),
      name: pool.attributes.name,
      dexId: idAddress(pool.relationships.dex),
      liquidityUsd: decimal(pool.attributes.reserve_in_usd),
      volume24hUsd: decimal(pool.attributes.volume_usd?.h24),
      poolCreatedAt: Number.isNaN(created) ? null : new Date(created),
    };
    const current = best.get(mint);
    if (!current || liquidity(row) > liquidity(current)) best.set(mint, row);
  }
  return [...best.values()];
}

export type SweepDeps = {
  /** Null when the provider failed or live data is off. */
  fetch: (source: CandidateSource) => Promise<CgPool[] | null>;
  governorMode: () => Promise<GovernorMode>;
  record: (pools: SweepPool[], source: string, now: Date) => Promise<CandidateRef[]>;
  /** Queues `screen-candidate` for a candidate. */
  enqueueScreen: (candidateId: string, now: Date) => Promise<unknown>;
  now: () => Date;
};

export type SweepResult =
  | { status: 'skipped'; reason: 'no_providers' | 'governor' }
  | { status: 'failed' }
  | { status: 'done'; seen: number; queued: number };

/** Candidates in these states are looked at again each sweep; analyzed ones are left to monitoring. */
const SCREENED_AGAIN = new Set(['DISCOVERED', 'REJECTED', 'QUALIFIED', 'EXPIRED']);

/**
 * `sweep-megafilter`, `sweep-new-pools`, `sweep-trending` (FR-DISC-01, MONITORING §3.2): the
 * governor slows discovery at 70 % of the daily budget and stops it at 95 %.
 */
export async function runSweep(
  deps: SweepDeps,
  source: CandidateSource,
  intervalMin: number,
): Promise<SweepResult> {
  const now = deps.now();
  const factor = governorPolicy(await deps.governorMode()).discoveryIntervalFactor;
  if (factor === null) return { status: 'skipped', reason: 'governor' };
  // A factor of 2 runs every second sweep.
  if (factor > 1 && Math.floor(now.getTime() / (intervalMin * 60_000)) % factor !== 0) {
    return { status: 'skipped', reason: 'governor' };
  }

  const pools = await deps.fetch(source);
  if (pools === null) return { status: 'failed' };

  const candidates = await deps.record(toSweepPools(pools), source, now);
  const toScreen = candidates.filter((candidate) => SCREENED_AGAIN.has(candidate.state));
  for (const candidate of toScreen) await deps.enqueueScreen(candidate.id, now);
  return { status: 'done', seen: candidates.length, queued: toScreen.length };
}

/** The source a sweep job name stands for; null for any other job. */
export function sweepSource(jobName: string): CandidateSource | null {
  if (jobName === DISCOVERY_JOBS.sweepMegafilter) return 'megafilter';
  if (jobName === DISCOVERY_JOBS.sweepNewPools) return 'new_pools';
  if (jobName === DISCOVERY_JOBS.sweepTrending) return 'trending_pools';
  return null;
}

/** Megafilter filters: the screen's own limits, so what comes back can qualify (FR-DISC-01). */
export const MEGAFILTER_QUERY = {
  reserve_in_usd_min: DISCOVERY.minLiquidityUsd,
  h24_volume_usd_min: DISCOVERY.minVolume24hUsd,
  pool_created_hour_max: DISCOVERY.sweepMaxPoolAgeHours,
  sort: 'h24_volume_usd_desc',
} as const;
