// Plain facts for the explanation layer (FR-AI-01, FR-AI-02). These shapes match what
// `@degenguard/ai` turns into evidence packs; this package does not import it.
import type { PrismaClient } from './generated/prisma/client.js';
import { latestTokenPrice } from './positions.js';

type ScoreKindName = 'entry' | 'safety' | 'exitability';
const KINDS = ['entry', 'safety', 'exitability'] as const satisfies readonly ScoreKindName[];

export type ScoreFacts = {
  entry: number | null;
  safety: number | null;
  exitability: number | null;
};
export type FlagFacts = { code: string; severity: string };

export type AlertEventSource = {
  eventId: string;
  tokenId: string;
  mint: string;
  isSimulated: boolean;
  input: {
    title: string;
    plainSummary: string;
    severity: string;
    ruleCode: string | null;
    detectedAt: string;
    sourceObservedAt: string | null;
    evidence: unknown;
    symbol: string | null;
    scores: ScoreFacts;
    flags: FlagFacts[];
  };
};

export type TokenSource = {
  tokenId: string;
  mint: string;
  isSimulated: boolean;
  input: {
    symbol: string | null;
    asOf: string;
    scores: ScoreFacts;
    labels: { entry: string | null; safety: string | null; exitability: string | null };
    liquidityUsd: number | null;
    volume24hUsd: number | null;
    poolAgeHours: number | null;
    priceUsd: number | null;
    exitSizeUsd: number | null;
    exitLossPct: number | null;
    flags: FlagFacts[];
    change?: { kind: string; before: number | null; after: number | null };
  };
};

const num = (value: { toString: () => string } | null | undefined): number | null =>
  value === null || value === undefined ? null : Number(value.toString());

/** The newest score of each kind, which is what "current scores" means in an explanation. */
async function latestScores(prisma: PrismaClient, tokenId: string) {
  const rows = await prisma.tokenScore.findMany({
    where: { tokenId },
    orderBy: { asOf: 'desc' },
    distinct: ['kind'],
  });
  const of = (kind: ScoreKindName) => rows.find((row) => row.kind === kind);
  const scores: ScoreFacts = {
    entry: of('entry')?.value ?? null,
    safety: of('safety')?.value ?? null,
    exitability: of('exitability')?.value ?? null,
  };
  // Scores do not store a flag's severity, so each active flag is listed as "active".
  const codes = [...new Set(rows.flatMap((row) => row.flags))].sort();
  return {
    rows,
    scores,
    labels: Object.fromEntries(
      KINDS.map((kind) => [kind, of(kind)?.label ?? null]),
    ) as TokenSource['input']['labels'],
    flags: codes.map((code) => ({ code, severity: 'active' })),
    asOf: rows.reduce<Date | null>(
      (newest, row) => (!newest || row.asOf > newest ? row.asOf : newest),
      null,
    ),
  };
}

/** Null when the event does not exist or, with `userId`, is not that user's. */
export async function readAlertEventSource(
  prisma: PrismaClient,
  eventId: string,
  userId?: string,
): Promise<AlertEventSource | null> {
  const event = await prisma.alertEvent.findFirst({
    where: { id: eventId, ...(userId ? { userId } : {}) },
    include: {
      token: { select: { mint: true, symbol: true } },
      riskEvent: { select: { ruleCode: true } },
    },
  });
  if (!event) return null;
  const current = await latestScores(prisma, event.tokenId);
  return {
    eventId: event.id,
    tokenId: event.tokenId,
    mint: event.token.mint,
    isSimulated: event.isSimulated,
    input: {
      title: event.title,
      plainSummary: event.plainSummary,
      severity: event.severity,
      ruleCode: event.riskEvent?.ruleCode ?? null,
      detectedAt: event.detectedAt.toISOString(),
      sourceObservedAt: event.sourceObservedAt?.toISOString() ?? null,
      evidence: event.evidenceJson,
      symbol: event.token.symbol,
      scores: current.scores,
      flags: current.flags,
    },
  };
}

/** Null when we have not analyzed the token. `scoreKind` asks how that score moved between its last two readings. */
export async function readTokenSource(
  prisma: PrismaClient,
  mint: string,
  scoreKind?: ScoreKindName,
): Promise<TokenSource | null> {
  const token = await prisma.token.findUnique({ where: { mint } });
  if (!token) return null;
  const current = await latestScores(prisma, token.id);
  if (current.rows.length === 0 || !current.asOf) return null;

  const price = await latestTokenPrice(prisma, token.id);
  const pool = await prisma.poolSnapshot.findFirst({
    where: { pool: { tokenId: token.id }, reserveUsd: { not: null } },
    orderBy: { observedAt: 'desc' },
    include: { pool: { select: { createdAtOnchain: true } } },
  });
  const quote = await prisma.exitQuote.findFirst({
    where: { tokenId: token.id },
    orderBy: { observedAt: 'desc' },
  });
  const volume = (pool?.volumeJson as { h24?: unknown } | null)?.h24;
  const ageMs = pool?.pool.createdAtOnchain
    ? current.asOf.getTime() - pool.pool.createdAtOnchain.getTime()
    : null;

  let change: TokenSource['input']['change'];
  if (scoreKind) {
    const two = await prisma.tokenScore.findMany({
      where: { tokenId: token.id, kind: scoreKind },
      orderBy: { asOf: 'desc' },
      take: 2,
    });
    if (two.length < 2) return null;
    change = { kind: scoreKind, before: two[1]?.value ?? null, after: two[0]?.value ?? null };
  }

  return {
    tokenId: token.id,
    mint,
    isSimulated: token.isSimulated,
    input: {
      symbol: token.symbol,
      asOf: current.asOf.toISOString(),
      scores: current.scores,
      labels: current.labels,
      liquidityUsd: num(pool?.reserveUsd),
      volume24hUsd:
        typeof volume === 'string' || typeof volume === 'number' ? Number(volume) : null,
      poolAgeHours: ageMs === null ? null : Math.max(0, Math.round(ageMs / 3_600_000)),
      priceUsd: price ? Number(price.priceUsd) : null,
      exitSizeUsd: num(quote?.sizeUsd),
      exitLossPct: num(quote?.lossPct),
      flags: current.flags,
      ...(change ? { change } : {}),
    },
  };
}
