// Discovery candidates (PRD §7.1, FR-DISC-01…04): what the sweeps found and where each token is
// in its lifecycle. One row per token, so running a sweep twice never makes duplicates.
import type { CandidateState, Prisma, PrismaClient } from './generated/prisma/client.js';

export type SweepPool = {
  poolAddress: string;
  mint: string;
  symbol: string | null;
  name: string | null;
  dexId: string | null;
  /** Decimal strings, or null when the provider left them out. */
  liquidityUsd: string | null;
  volume24hUsd: string | null;
  poolCreatedAt: Date | null;
};

export type CandidateRef = { id: string; mint: string; state: CandidateState };

/**
 * Writes what a sweep saw: the token and pool if new, and the candidate row. A candidate
 * keeps its state here; the screen decides what happens to it next.
 */
export async function recordSweep(
  prisma: PrismaClient,
  pools: SweepPool[],
  source: string,
  now: Date,
): Promise<CandidateRef[]> {
  const found: CandidateRef[] = [];
  for (const pool of pools) {
    const token = await prisma.token.upsert({
      where: { mint: pool.mint },
      create: {
        mint: pool.mint,
        symbol: pool.symbol,
        name: pool.name,
        source: 'coingecko',
        observedAt: now,
      },
      update: {},
      select: { id: true },
    });
    const poolRow = await prisma.pool.upsert({
      where: { address: pool.poolAddress },
      create: {
        address: pool.poolAddress,
        tokenId: token.id,
        dexId: pool.dexId,
        createdAtOnchain: pool.poolCreatedAt,
        source: 'coingecko',
        observedAt: now,
      },
      update: {},
      select: { id: true },
    });
    const figures = {
      poolId: poolRow.id,
      source,
      liquidityUsd: pool.liquidityUsd,
      volume24hUsd: pool.volume24hUsd,
      poolCreatedAt: pool.poolCreatedAt,
      lastSeenAt: now,
    };
    const candidate = await prisma.discoveryCandidate.upsert({
      where: { tokenId: token.id },
      create: { tokenId: token.id, ...figures, stateChangedAt: now, discoveredAt: now },
      update: figures,
      select: { id: true, state: true },
    });
    found.push({ id: candidate.id, mint: pool.mint, state: candidate.state });
  }
  return found;
}

export const readCandidate = (prisma: PrismaClient, id: string) =>
  prisma.discoveryCandidate.findUnique({
    where: { id },
    include: { token: { select: { mint: true } } },
  });

/** Moves a candidate to a state with the reasons for it. `stateChangedAt` moves only on a change. */
export async function setCandidateState(
  prisma: PrismaClient,
  id: string,
  state: CandidateState,
  reasons: string[],
  now: Date,
): Promise<void> {
  const current = await prisma.discoveryCandidate.findUnique({
    where: { id },
    select: { state: true },
  });
  if (!current) return;
  await prisma.discoveryCandidate.update({
    where: { id },
    data: {
      state,
      reasonsJson: reasons,
      ...(current.state === state ? {} : { stateChangedAt: now }),
      // A fresh state starts a fresh count of failing time.
      ...(current.state === state ? {} : { failingSince: null }),
    },
  });
}

const utcDayStart = (now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

/**
 * Takes one of today's analysis slots (`discovery.max_candidates_per_day`). The count and the
 * claim happen under one lock, so concurrent jobs cannot go over the cap.
 */
export async function claimAnalysisSlot(
  prisma: PrismaClient,
  id: string,
  cap: number,
  now: Date,
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('discovery_analysis_cap'))`;
    const used = await tx.discoveryCandidate.count({
      where: { analysisStartedAt: { gte: utcDayStart(now) } },
    });
    if (used >= cap) return false;
    await tx.discoveryCandidate.update({ where: { id }, data: { analysisStartedAt: now } });
    return true;
  });
}

/** Gives a slot back when the analysis did not happen, so a provider outage does not burn the cap. */
export const releaseAnalysisSlot = (prisma: PrismaClient, id: string) =>
  prisma.discoveryCandidate.update({ where: { id }, data: { analysisStartedAt: null } });

export const countAnalysesToday = (prisma: PrismaClient, now: Date) =>
  prisma.discoveryCandidate.count({ where: { analysisStartedAt: { gte: utcDayStart(now) } } });

/** Tokens whose candidate is published: they are monitored in tier 3 (MONITORING §4). */
export async function readPublishedTokenIds(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.discoveryCandidate.findMany({
    where: { state: 'PUBLISHED', isSimulated: false },
    select: { tokenId: true },
  });
  return rows.map((row) => row.tokenId);
}

export type LifecycleRow = {
  id: string;
  state: CandidateState;
  stateChangedAt: Date;
  failingSince: Date | null;
  liquidityUsd: string | null;
  volume24hUsd: string | null;
  poolCreatedAt: Date | null;
  /** Set when newer figures than the sweep's exist (analyzed and published tokens are refreshed). */
  fromSnapshot: boolean;
  /** When these figures were observed: the snapshot's time, or the last sweep that saw it. */
  observedAt: Date;
};

const h24 = (volumeJson: Prisma.JsonValue | null): string | null => {
  if (typeof volumeJson !== 'object' || volumeJson === null || Array.isArray(volumeJson)) {
    return null;
  }
  const value = volumeJson['h24'];
  return typeof value === 'string' ? value : null;
};

/**
 * Candidates that can still expire, with the freshest figures we have: the latest pool
 * snapshot for analyzed and published tokens (monitoring keeps it current), otherwise the
 * figures from the last sweep.
 */
export async function readLifecycleRows(prisma: PrismaClient): Promise<LifecycleRow[]> {
  const rows = await prisma.discoveryCandidate.findMany({
    where: { state: { not: 'EXPIRED' }, isSimulated: false },
    include: {
      token: {
        select: {
          pools: {
            select: { snapshots: { orderBy: { observedAt: 'desc' }, take: 1 } },
          },
        },
      },
    },
  });
  return rows.map((row) => {
    const snapshots = row.token.pools.flatMap((pool) => pool.snapshots);
    const latest = snapshots.sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime())[0];
    const useSnapshot =
      (row.state === 'ANALYZED' || row.state === 'PUBLISHED') && latest !== undefined;
    return {
      id: row.id,
      state: row.state,
      stateChangedAt: row.stateChangedAt,
      failingSince: row.failingSince,
      liquidityUsd: useSnapshot
        ? (latest.reserveUsd?.toString() ?? null)
        : (row.liquidityUsd?.toString() ?? null),
      volume24hUsd: useSnapshot ? h24(latest.volumeJson) : (row.volume24hUsd?.toString() ?? null),
      poolCreatedAt: row.poolCreatedAt,
      fromSnapshot: useSnapshot,
      observedAt: useSnapshot ? latest.observedAt : row.lastSeenAt,
    };
  });
}

export const markCandidateFailing = (prisma: PrismaClient, id: string, since: Date | null) =>
  prisma.discoveryCandidate.update({ where: { id }, data: { failingSince: since } });

export const expireCandidate = (prisma: PrismaClient, id: string, now: Date) =>
  setCandidateState(prisma, id, 'EXPIRED', [], now);
