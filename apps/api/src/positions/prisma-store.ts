import {
  closePosition,
  countOpenPositions,
  createPosition,
  exitSizeFor,
  latestTokenPrice,
  listPositions,
  readPosition,
  readPositionMarket,
  updatePosition,
  type PositionRow,
  type PrismaClient,
} from '@degenguard/database';
import type { PositionDetail, PositionView } from '@degenguard/validation';

import { pnlOf, valueOf } from './present.js';
import type { PositionStore } from './store.js';

export const presentPosition = (row: PositionRow, priceUsd: string | null): PositionView => {
  const quantity = row.quantity.toString();
  const entry = row.entryPriceUsd?.toString() ?? null;
  return {
    id: row.id,
    mint: row.token.mint,
    symbol: row.token.symbol,
    name: row.token.name,
    imageUrl: row.token.imageUrl,
    source: row.source,
    quantity,
    entryPriceUsd: entry,
    openedAt: row.openedAt?.toISOString() ?? null,
    note: row.note,
    status: row.status,
    exitSizeUsd: row.exitSizeUsd?.toString() ?? null,
    createdAt: row.createdAt.toISOString(),
    priceUsd,
    valueUsd: valueOf(quantity, priceUsd),
    pnl: pnlOf(quantity, entry, priceUsd),
  };
};

export function prismaPositionStore(prisma: PrismaClient): PositionStore {
  async function detail(row: PositionRow): Promise<PositionDetail> {
    const market = await readPositionMarket(prisma, row.tokenId, row.exitSizeUsd);
    return {
      ...presentPosition(row, market.priceUsd),
      priceObservedAt: market.priceObservedAt?.toISOString() ?? null,
      exit: market.exit
        ? {
            sizeUsd: market.exit.sizeUsd,
            estimatedLossPct: market.exit.lossPct === null ? null : Number(market.exit.lossPct),
            estimatedReceiveUsd: market.exit.outUsd,
            method: market.exit.method,
            observedAt: market.exit.observedAt.toISOString(),
          }
        : null,
      exitability: market.exitability
        ? {
            value: market.exitability.value,
            label: market.exitability.label,
            asOf: market.exitability.asOf.toISOString(),
          }
        : null,
    };
  }

  return {
    tokenByMint: (mint) => prisma.token.findUnique({ where: { mint }, select: { id: true } }),
    count: (userId) => countOpenPositions(prisma, userId),
    async create(userId, tokenId, input) {
      const exitSize = await exitSizeFor(prisma, tokenId, input.quantity);
      const row = await createPosition(
        prisma,
        userId,
        tokenId,
        {
          quantity: input.quantity,
          entryPriceUsd: input.entryPriceUsd ?? null,
          openedAt: input.openedAt ? new Date(input.openedAt) : null,
          note: input.note ? input.note : null,
        },
        exitSize,
      );
      return detail(row);
    },
    async list(userId) {
      const rows = await listPositions(prisma, userId);
      return Promise.all(
        rows.map(async (row) =>
          presentPosition(row, (await latestTokenPrice(prisma, row.tokenId))?.priceUsd ?? null),
        ),
      );
    },
    async get(userId, id) {
      const row = await readPosition(prisma, userId, id);
      return row ? detail(row) : null;
    },
    async update(userId, id, patch) {
      const current = await readPosition(prisma, userId, id);
      if (current?.status !== 'OPEN') return null;
      const exitSize =
        patch.quantity === undefined
          ? undefined
          : await exitSizeFor(prisma, current.tokenId, patch.quantity);
      const row = await updatePosition(
        prisma,
        userId,
        id,
        {
          ...(patch.quantity === undefined ? {} : { quantity: patch.quantity }),
          ...(patch.entryPriceUsd === undefined ? {} : { entryPriceUsd: patch.entryPriceUsd }),
          ...(patch.openedAt === undefined
            ? {}
            : { openedAt: patch.openedAt === null ? null : new Date(patch.openedAt) }),
          ...(patch.note === undefined ? {} : { note: patch.note }),
        },
        exitSize,
      );
      return row ? detail(row) : null;
    },
    close: (userId, id) => closePosition(prisma, userId, id, new Date()),
  };
}
