// What the Telegram bot reads and writes for a user (MONITORING §12).
import {
  DEFAULT_WATCHLIST_NAME,
  USER_LIMITS,
  type ScoreKind,
  type Severity,
} from '@degenguard/shared';

import type { PrismaClient } from './generated/prisma/client.js';

export type BotWatchResult =
  | { status: 'unknown_token' }
  | { status: 'added' | 'already'; symbol: string | null; alertCreated: boolean }
  | { status: 'list_full' };

/**
 * Puts a token on the user's first watchlist, with the default risk alert, the way the web
 * app does. A token we have never analyzed is reported, not created: analysis comes first.
 */
export async function watchTokenForUser(
  prisma: PrismaClient,
  userId: string,
  mint: string,
): Promise<BotWatchResult> {
  const token = await prisma.token.findUnique({
    where: { mint },
    select: { id: true, symbol: true },
  });
  if (!token) return { status: 'unknown_token' };

  const list =
    (await prisma.watchlist.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' } })) ??
    (await prisma.watchlist.create({ data: { userId, name: DEFAULT_WATCHLIST_NAME } }));

  const existing = await prisma.watchlistToken.findUnique({
    where: { watchlistId_tokenId: { watchlistId: list.id, tokenId: token.id } },
  });
  if (!existing) {
    const count = await prisma.watchlistToken.count({ where: { watchlistId: list.id } });
    if (count >= USER_LIMITS.tokensPerWatchlist) return { status: 'list_full' };
    await prisma.watchlistToken.create({ data: { watchlistId: list.id, tokenId: token.id } });
  }

  // One default alert per token and user, however many lists hold the token.
  let alertCreated = false;
  const hasAlert = await prisma.alert.findFirst({
    where: { userId, tokenId: token.id, type: 'SAFETY_RISK', status: { not: 'DELETED' } },
    select: { id: true },
  });
  if (!hasAlert) {
    const alerts = await prisma.alert.count({ where: { userId, status: { not: 'DELETED' } } });
    if (alerts < USER_LIMITS.alerts) {
      await prisma.alert.create({
        data: {
          userId,
          tokenId: token.id,
          type: 'SAFETY_RISK',
          params: { minSeverity: 'high' },
          channels: ['web', 'telegram'],
        },
      });
      alertCreated = true;
    }
  }
  return { status: existing ? 'already' : 'added', symbol: token.symbol, alertCreated };
}

export type BotScore = {
  value: number | null;
  label: string;
  confidence: number;
  asOf: Date;
};

export type BotTokenSummary = {
  symbol: string | null;
  name: string | null;
  isSimulated: boolean;
  scores: Record<ScoreKind, BotScore | null>;
};

const KINDS = ['entry', 'safety', 'exitability'] as const satisfies readonly ScoreKind[];

/** The newest score of each kind for a token, or null when we have not analyzed it. */
export async function readTokenSummary(
  prisma: PrismaClient,
  mint: string,
): Promise<BotTokenSummary | null> {
  const token = await prisma.token.findUnique({
    where: { mint },
    select: { id: true, symbol: true, name: true, isSimulated: true },
  });
  if (!token) return null;
  const rows = await prisma.tokenScore.findMany({
    where: { tokenId: token.id, kind: { in: [...KINDS] } },
    orderBy: { asOf: 'desc' },
    distinct: ['kind'],
  });
  const pick = (kind: ScoreKind): BotScore | null => {
    const row = rows.find((r) => r.kind === kind);
    return row
      ? {
          value: row.value,
          label: row.label,
          confidence: Number(row.confidence),
          asOf: row.asOf,
        }
      : null;
  };
  return {
    symbol: token.symbol,
    name: token.name,
    isSimulated: token.isSimulated,
    scores: { entry: pick('entry'), safety: pick('safety'), exitability: pick('exitability') },
  };
}

export type BotEvent = {
  id: string;
  severity: Severity;
  title: string;
  detectedAt: Date;
  isSimulated: boolean;
};

/** The user's newest events that are still open. */
export async function readOpenEvents(
  prisma: PrismaClient,
  userId: string,
  limit: number,
): Promise<BotEvent[]> {
  const rows = await prisma.alertEvent.findMany({
    where: { userId, state: 'OPEN' },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: { id: true, severity: true, title: true, detectedAt: true, isSimulated: true },
  });
  return rows;
}
