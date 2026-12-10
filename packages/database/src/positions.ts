// Manual positions (PRD §8.2, FR-WATCH-04, FR-WATCH-05). A position says what the user holds;
// DegenGuard only reads prices and quotes for it. Every call is scoped by the user.
import { Prisma, type PrismaClient } from './generated/prisma/client.js';

export type PositionInput = {
  quantity: string;
  /** Null when unknown: profit and loss are then not shown. */
  entryPriceUsd: string | null;
  openedAt: Date | null;
  note: string | null;
};

const include = {
  token: { select: { mint: true, symbol: true, name: true, imageUrl: true } },
} as const;

export type PositionRow = Awaited<ReturnType<typeof readPosition>> & object;

/** The best current USD price we hold for the token: its deepest pool's latest snapshot. */
export async function latestTokenPrice(
  prisma: PrismaClient,
  tokenId: string,
): Promise<{ priceUsd: string; observedAt: Date } | null> {
  const latest = await prisma.poolSnapshot.findMany({
    where: { pool: { tokenId }, priceUsd: { not: null }, isSimulated: false },
    orderBy: { observedAt: 'desc' },
    distinct: ['poolId'],
    select: { priceUsd: true, reserveUsd: true, observedAt: true },
  });
  const deepest = latest.sort(
    (a, b) => Number(b.reserveUsd?.toString() ?? 0) - Number(a.reserveUsd?.toString() ?? 0),
  )[0];
  return deepest?.priceUsd
    ? { priceUsd: deepest.priceUsd.toString(), observedAt: deepest.observedAt }
    : null;
}

/** Quote size in whole dollars, or null when there is no price: quantity times price. */
export async function exitSizeFor(
  prisma: PrismaClient,
  tokenId: string,
  quantity: string,
): Promise<string | null> {
  const price = await latestTokenPrice(prisma, tokenId);
  if (!price) return null;
  const size = new Prisma.Decimal(quantity).mul(price.priceUsd);
  return size.gt(0) ? size.toDecimalPlaces(2).toString() : null;
}

export const countOpenPositions = (prisma: PrismaClient, userId: string) =>
  prisma.position.count({ where: { userId, status: 'OPEN' } });

export const createPosition = (
  prisma: PrismaClient,
  userId: string,
  tokenId: string,
  input: PositionInput,
  exitSizeUsd: string | null,
) =>
  prisma.position.create({
    data: { userId, tokenId, ...input, exitSizeUsd },
    include,
  });

export const listPositions = (prisma: PrismaClient, userId: string) =>
  prisma.position.findMany({
    where: { userId, status: 'OPEN' },
    orderBy: { createdAt: 'desc' },
    include,
  });

/** Null when the position is not this user's. */
export const readPosition = (prisma: PrismaClient, userId: string, id: string) =>
  prisma.position.findFirst({ where: { id, userId }, include });

/** Null when the position is not this user's or is closed. */
export async function updatePosition(
  prisma: PrismaClient,
  userId: string,
  id: string,
  patch: Partial<PositionInput>,
  exitSizeUsd: string | null | undefined,
) {
  const found = await prisma.position.findFirst({
    where: { id, userId, status: 'OPEN' },
    select: { id: true },
  });
  if (!found) return null;
  return prisma.position.update({
    where: { id },
    data: { ...patch, ...(exitSizeUsd === undefined ? {} : { exitSizeUsd }) },
    include,
  });
}

/**
 * Closes a position and removes the target and stop alerts made from it. Null when it is not
 * this user's or is already closed.
 */
export async function closePosition(prisma: PrismaClient, userId: string, id: string, now: Date) {
  const found = await prisma.position.findFirst({
    where: { id, userId, status: 'OPEN' },
    select: { id: true },
  });
  if (!found) return false;
  await prisma.$transaction([
    prisma.position.update({ where: { id }, data: { status: 'CLOSED', closedAt: now } }),
    prisma.alert.updateMany({
      where: { positionId: id, status: { not: 'DELETED' } },
      data: { status: 'DELETED' },
    }),
  ]);
  return true;
}

export type PositionMarket = {
  priceUsd: string | null;
  priceObservedAt: Date | null;
  /** Latest quote made for exactly the position's size; null until one exists. */
  exit: {
    sizeUsd: string;
    lossPct: string | null;
    outUsd: string | null;
    method: string;
    observedAt: Date;
  } | null;
  /** Latest exitability score made for the position's size. */
  exitability: { value: number | null; label: string; asOf: Date } | null;
};

/** What the position page shows beside the position itself. */
export async function readPositionMarket(
  prisma: PrismaClient,
  tokenId: string,
  exitSizeUsd: { toString: () => string } | null,
): Promise<PositionMarket> {
  const price = await latestTokenPrice(prisma, tokenId);
  const size = exitSizeUsd?.toString() ?? null;
  const [quote, score] =
    size === null
      ? [null, null]
      : await Promise.all([
          prisma.exitQuote.findFirst({
            where: { tokenId, sizeUsd: size, isSimulated: false },
            orderBy: { observedAt: 'desc' },
          }),
          prisma.tokenScore.findFirst({
            where: { tokenId, kind: 'exitability', positionSizeUsd: size, isSimulated: false },
            orderBy: { asOf: 'desc' },
          }),
        ]);
  return {
    priceUsd: price?.priceUsd ?? null,
    priceObservedAt: price?.observedAt ?? null,
    exit: quote
      ? {
          sizeUsd: quote.sizeUsd.toString(),
          lossPct: quote.lossPct?.toString() ?? null,
          outUsd: quote.outUsd?.toString() ?? null,
          method: quote.method,
          observedAt: quote.observedAt,
        }
      : null,
    exitability: score ? { value: score.value, label: score.label, asOf: score.asOf } : null,
  };
}
