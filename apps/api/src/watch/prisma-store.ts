import type { PrismaClient } from '@degenguard/database';
import { DEFAULT_WATCHLIST_NAME, type ScoreKind } from '@degenguard/shared';
import type { Watchlist } from '@degenguard/validation';

import type { WatchStore } from './store.js';

const KINDS = ['entry', 'safety', 'exitability'] as const satisfies readonly ScoreKind[];

export function prismaWatchStore(prisma: PrismaClient): WatchStore {
  async function present(
    rows: { id: string; name: string; createdAt: Date; tokens: { tokenId: string }[] }[],
  ): Promise<Watchlist[]> {
    const tokenIds = [...new Set(rows.flatMap((row) => row.tokens.map((t) => t.tokenId)))];
    const [tokens, monitoring, scores] = await Promise.all([
      prisma.token.findMany({ where: { id: { in: tokenIds } } }),
      prisma.tokenMonitoring.findMany({ where: { tokenId: { in: tokenIds } } }),
      // The newest score of each kind for each token.
      prisma.tokenScore.findMany({
        where: { tokenId: { in: tokenIds }, kind: { in: [...KINDS] } },
        orderBy: { asOf: 'desc' },
        distinct: ['tokenId', 'kind'],
      }),
    ]);
    const byId = new Map(tokens.map((token) => [token.id, token]));
    const tierOf = new Map(monitoring.map((row) => [row.tokenId, row.tier]));
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      createdAt: row.createdAt.toISOString(),
      tokens: row.tokens.flatMap(({ tokenId }) => {
        const token = byId.get(tokenId);
        if (!token) return [];
        const mine = scores.filter((score) => score.tokenId === tokenId);
        const value = (kind: ScoreKind) => mine.find((score) => score.kind === kind)?.value ?? null;
        const newest = mine.reduce<Date | null>(
          (latest, score) => (latest === null || score.asOf > latest ? score.asOf : latest),
          null,
        );
        return [
          {
            mint: token.mint,
            symbol: token.symbol,
            name: token.name,
            imageUrl: token.imageUrl,
            scores: {
              entry: value('entry'),
              safety: value('safety'),
              exitability: value('exitability'),
            },
            asOf: newest?.toISOString() ?? null,
            isSimulated: token.isSimulated,
            latestFlag: null,
            // Not yet assigned (the assigner runs every minute) or not monitored.
            tier: tierOf.get(tokenId) ?? null,
          },
        ];
      }),
    }));
  }

  const listRows = (where: { userId: string; id?: string }) =>
    prisma.watchlist.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        createdAt: true,
        tokens: { select: { tokenId: true }, orderBy: { addedAt: 'desc' } },
      },
    });

  return {
    async ensureDefaultList(userId) {
      if ((await prisma.watchlist.count({ where: { userId } })) === 0) {
        await prisma.watchlist.create({ data: { userId, name: DEFAULT_WATCHLIST_NAME } });
      }
    },
    async lists(userId) {
      return present(await listRows({ userId }));
    },
    listCount: (userId) => prisma.watchlist.count({ where: { userId } }),
    async createList(userId, name) {
      const created = await prisma.watchlist.create({ data: { userId, name } });
      return {
        id: created.id,
        name: created.name,
        createdAt: created.createdAt.toISOString(),
        tokens: [],
      };
    },
    async renameList(userId, listId, name) {
      const { count } = await prisma.watchlist.updateMany({
        where: { id: listId, userId },
        data: { name },
      });
      if (count === 0) return null;
      return (await present(await listRows({ userId, id: listId })))[0] ?? null;
    },
    async deleteList(userId, listId) {
      const { count } = await prisma.watchlist.deleteMany({ where: { id: listId, userId } });
      return count > 0;
    },
    async listInfo(userId, listId) {
      const list = await prisma.watchlist.findFirst({
        where: { id: listId, userId },
        select: { _count: { select: { tokens: true } } },
      });
      return list ? { tokenCount: list._count.tokens } : null;
    },
    tokenByMint: (mint) => prisma.token.findUnique({ where: { mint }, select: { id: true } }),
    async addToken(watchlistId, tokenId) {
      const existing = await prisma.watchlistToken.findUnique({
        where: { watchlistId_tokenId: { watchlistId, tokenId } },
      });
      if (existing) return { added: false, addedAt: existing.addedAt };
      const created = await prisma.watchlistToken.create({ data: { watchlistId, tokenId } });
      return { added: true, addedAt: created.addedAt };
    },
    async removeToken(userId, listId, mint) {
      const { count } = await prisma.watchlistToken.deleteMany({
        where: { watchlistId: listId, watchlist: { userId }, token: { mint } },
      });
      return count > 0;
    },
    alertCount: (userId) => prisma.alert.count({ where: { userId, status: { not: 'DELETED' } } }),
    async findSafetyAlert(userId, tokenId) {
      const alert = await prisma.alert.findFirst({
        where: { userId, tokenId, type: 'SAFETY_RISK', status: { not: 'DELETED' } },
        select: { id: true },
      });
      return alert?.id ?? null;
    },
    async createSafetyAlert(userId, tokenId, minSeverity) {
      const alert = await prisma.alert.create({
        data: {
          userId,
          tokenId,
          type: 'SAFETY_RISK',
          params: { minSeverity },
          channels: ['web', 'telegram'],
        },
      });
      return alert.id;
    },
    async retireOrphanSafetyAlerts(userId) {
      await prisma.alert.updateMany({
        where: {
          userId,
          type: 'SAFETY_RISK',
          status: { not: 'DELETED' },
          token: { watchlistTokens: { none: { watchlist: { userId } } } },
        },
        data: { status: 'DELETED' },
      });
    },
  };
}
