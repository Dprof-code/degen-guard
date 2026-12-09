// Monitoring tiers (MONITORING §4): who is watched, and the tier each token is in.
import type { PrismaClient } from './generated/prisma/client.js';

export type WatchReason = 'watchlist' | 'alert' | 'position';
export type TokenWatchers = {
  tokenId: string;
  reasons: WatchReason[];
  users: number;
  /** Total USD size of open positions in the token, when there are any. */
  positionValueUsd?: number;
};

/**
 * Tokens on any watchlist, with an active alert or in an open position, with the number of
 * users behind each. A position puts the token in tier 1 (MONITORING §4).
 */
export async function readTokenWatchers(prisma: PrismaClient): Promise<TokenWatchers[]> {
  const [listed, alerts, positions] = await Promise.all([
    prisma.watchlistToken.findMany({
      where: { token: { isSimulated: false } },
      select: { tokenId: true, watchlist: { select: { userId: true } } },
    }),
    prisma.alert.findMany({
      where: { status: 'ACTIVE', token: { isSimulated: false } },
      select: { tokenId: true, userId: true },
    }),
    prisma.position.findMany({
      where: { status: 'OPEN', token: { isSimulated: false } },
      select: { tokenId: true, userId: true, exitSizeUsd: true },
    }),
  ]);

  const found = new Map<string, { reasons: Set<WatchReason>; users: Set<string>; value: number }>();
  const note = (tokenId: string, userId: string, reason: WatchReason) => {
    const entry = found.get(tokenId) ?? { reasons: new Set(), users: new Set(), value: 0 };
    entry.reasons.add(reason);
    entry.users.add(userId);
    found.set(tokenId, entry);
  };
  for (const row of listed) note(row.tokenId, row.watchlist.userId, 'watchlist');
  for (const row of alerts) note(row.tokenId, row.userId, 'alert');
  for (const row of positions) {
    note(row.tokenId, row.userId, 'position');
    const entry = found.get(row.tokenId);
    if (entry) entry.value += Number(row.exitSizeUsd?.toString() ?? 0);
  }

  return [...found].map(([tokenId, { reasons, users, value }]) => ({
    tokenId,
    reasons: [...reasons],
    users: users.size,
    ...(value > 0 ? { positionValueUsd: value } : {}),
  }));
}

export type TierRow = {
  tokenId: string;
  tier: number;
  reasons: string[];
  capacityLimited: boolean;
};

/**
 * Makes `token_monitoring` match the assignments: new and changed rows are written, tokens
 * no longer monitored are removed. `changedAt` moves only when the tier itself changes.
 */
export async function writeTierAssignments(prisma: PrismaClient, rows: TierRow[], now: Date) {
  // Replayed tokens are put in a tier by their run, not by watchers, so they are left alone.
  const existing = new Map(
    (
      await prisma.tokenMonitoring.findMany({
        where: { token: { isSimulated: false } },
        select: { tokenId: true, tier: true },
      })
    ).map((row) => [row.tokenId, row.tier]),
  );
  const keep = new Set(rows.map((row) => row.tokenId));
  const gone = [...existing.keys()].filter((tokenId) => !keep.has(tokenId));

  await prisma.$transaction([
    prisma.tokenMonitoring.deleteMany({ where: { tokenId: { in: gone } } }),
    ...rows.map((row) =>
      prisma.tokenMonitoring.upsert({
        where: { tokenId: row.tokenId },
        create: { ...row, assignedAt: now, changedAt: now },
        update: {
          tier: row.tier,
          reasons: row.reasons,
          capacityLimited: row.capacityLimited,
          assignedAt: now,
          ...(existing.get(row.tokenId) === row.tier ? {} : { changedAt: now }),
        },
      }),
    ),
  ]);
  return {
    added: rows.filter((row) => !existing.has(row.tokenId)).length,
    changed: rows.filter(
      (row) => existing.has(row.tokenId) && existing.get(row.tokenId) !== row.tier,
    ).length,
    removed: gone.length,
  };
}

/** The tokens currently in a tier. */
/** A replay run watches its own token: a tier, until the run stops. */
export async function setReplayTier(prisma: PrismaClient, mint: string, tier: number, now: Date) {
  const token = await prisma.token.findUnique({
    where: { mint },
    select: { id: true, isSimulated: true },
  });
  // Only replayed tokens: a real token's tier comes from its watchers.
  if (!token?.isSimulated) return false;
  await prisma.tokenMonitoring.upsert({
    where: { tokenId: token.id },
    create: {
      tokenId: token.id,
      tier,
      reasons: ['replay'],
      capacityLimited: false,
      assignedAt: now,
      changedAt: now,
    },
    update: { tier, reasons: ['replay'], assignedAt: now, changedAt: now },
  });
  return true;
}

export async function clearReplayTier(prisma: PrismaClient, mint: string) {
  const { count } = await prisma.tokenMonitoring.deleteMany({
    where: { token: { mint, isSimulated: true } },
  });
  return count > 0;
}

export async function readTierTokens(prisma: PrismaClient, tier: number) {
  const rows = await prisma.tokenMonitoring.findMany({
    where: { tier },
    select: { token: { select: { id: true, mint: true } } },
    orderBy: { tokenId: 'asc' },
  });
  return rows.map((row) => row.token);
}
