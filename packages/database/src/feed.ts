// What the discovery feed and screener read (PRD §7.2, §7.3): published candidates with their
// latest scores and figures. Simulated rows never appear (invariant 9): the token, the
// candidate and each score or snapshot are all filtered.
import type { PrismaClient } from './generated/prisma/client.js';

export type FeedScore = { value: number | null; label: string; flags: string[]; asOf: Date };

export type FeedSource = {
  mint: string;
  symbol: string | null;
  name: string | null;
  imageUrl?: string | null;
  /** When the candidate was published. */
  publishedAt: Date;
  scores: { entry: FeedScore | null; safety: FeedScore | null; exitability: FeedScore | null };
  liquidityUsd: string | null;
  volume24hUsd: string | null;
  /** Volume of the last 6 hours, for the volume trend. */
  volume6hUsd: string | null;
  poolCreatedAt: Date | null;
  /** Null until the token has at least this much liquidity history (see MIN_HISTORY_MS). */
  liquidityChange6hPct: number | null;
  liquidityDrawdown6hPct: number | null;
  /** True while the token is still on its launchpad curve; null when unknown. */
  onLaunchpad: boolean | null;
  observedAt: Date | null;
};

const HOUR_MS = 3_600_000;
export const LIQUIDITY_WINDOW_MS = 6 * HOUR_MS;
/** A change over less than this is not reported: one snapshot says nothing about a trend. */
export const MIN_HISTORY_MS = HOUR_MS;

const num = (value: { toString: () => string } | null): number | null =>
  value === null ? null : Number(value.toString());

const jsonField = (json: unknown, key: string): string | null => {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const value = (json as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : null;
};

const onCurve = (launchpad: unknown): boolean | null => {
  if (typeof launchpad !== 'object' || launchpad === null || Array.isArray(launchpad)) return null;
  const completed = (launchpad as Record<string, unknown>)['completed'];
  return typeof completed === 'boolean' ? !completed : null;
};

export async function readFeedSources(prisma: PrismaClient, now: Date): Promise<FeedSource[]> {
  const candidates = await prisma.discoveryCandidate.findMany({
    where: { state: 'PUBLISHED', isSimulated: false, token: { isSimulated: false } },
    select: {
      tokenId: true,
      poolId: true,
      liquidityUsd: true,
      volume24hUsd: true,
      poolCreatedAt: true,
      stateChangedAt: true,
      token: { select: { mint: true, symbol: true, name: true, imageUrl: true } },
    },
  });
  if (candidates.length === 0) return [];
  const tokenIds = candidates.map((c) => c.tokenId);
  const poolIds = candidates.flatMap((c) => (c.poolId ? [c.poolId] : []));

  const [scores, latestSnapshots, windowSnapshots, poolSnapshots] = await Promise.all([
    prisma.tokenScore.findMany({
      where: { tokenId: { in: tokenIds }, isSimulated: false },
      orderBy: { asOf: 'desc' },
      distinct: ['tokenId', 'kind'],
      select: { tokenId: true, kind: true, value: true, label: true, flags: true, asOf: true },
    }),
    prisma.tokenSnapshot.findMany({
      where: { tokenId: { in: tokenIds }, isSimulated: false },
      orderBy: { observedAt: 'desc' },
      distinct: ['tokenId'],
      select: { tokenId: true, observedAt: true, liquidityUsdTotal: true, launchpadJson: true },
    }),
    prisma.tokenSnapshot.findMany({
      where: {
        tokenId: { in: tokenIds },
        isSimulated: false,
        observedAt: { gte: new Date(now.getTime() - LIQUIDITY_WINDOW_MS) },
        liquidityUsdTotal: { not: null },
      },
      orderBy: { observedAt: 'asc' },
      select: { tokenId: true, observedAt: true, liquidityUsdTotal: true },
    }),
    prisma.poolSnapshot.findMany({
      where: { poolId: { in: poolIds }, isSimulated: false },
      orderBy: { observedAt: 'desc' },
      distinct: ['poolId'],
      select: { poolId: true, volumeJson: true },
    }),
  ]);

  return candidates.map((candidate): FeedSource => {
    const mine = scores.filter((s) => s.tokenId === candidate.tokenId);
    const score = (kind: 'entry' | 'safety' | 'exitability'): FeedScore | null => {
      const row = mine.find((s) => s.kind === kind);
      return row ? { value: row.value, label: row.label, flags: row.flags, asOf: row.asOf } : null;
    };
    const latest = latestSnapshots.find((s) => s.tokenId === candidate.tokenId);
    const pool = poolSnapshots.find((s) => s.poolId === candidate.poolId);

    const series = windowSnapshots
      .filter((s) => s.tokenId === candidate.tokenId)
      .map((s) => ({ at: s.observedAt, usd: num(s.liquidityUsdTotal) }))
      .filter((s): s is { at: Date; usd: number } => s.usd !== null && s.usd > 0);
    const first = series[0];
    const last = series.at(-1);
    const enough = first && last && last.at.getTime() - first.at.getTime() >= MIN_HISTORY_MS;
    const peak = Math.max(0, ...series.map((s) => s.usd));

    return {
      mint: candidate.token.mint,
      symbol: candidate.token.symbol,
      name: candidate.token.name,
      imageUrl: candidate.token.imageUrl,
      publishedAt: candidate.stateChangedAt,
      scores: { entry: score('entry'), safety: score('safety'), exitability: score('exitability') },
      liquidityUsd:
        latest?.liquidityUsdTotal?.toString() ?? candidate.liquidityUsd?.toString() ?? null,
      volume24hUsd:
        jsonField(pool?.volumeJson, 'h24') ?? candidate.volume24hUsd?.toString() ?? null,
      volume6hUsd: jsonField(pool?.volumeJson, 'h6'),
      poolCreatedAt: candidate.poolCreatedAt,
      liquidityChange6hPct: enough ? ((last.usd - first.usd) / first.usd) * 100 : null,
      liquidityDrawdown6hPct: enough && peak > 0 ? ((peak - last.usd) / peak) * 100 : null,
      onLaunchpad: onCurve(latest?.launchpadJson),
      observedAt: latest?.observedAt ?? null,
    };
  });
}
