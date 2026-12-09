import {
  countOpenPositions,
  exitSizeFor,
  latestTokenPrice,
  readHoldingContext,
  readVerifiedWallets,
  upsertWalletPosition,
  type PrismaClient,
} from '@degenguard/database';

import { presentPosition } from '../positions/prisma-store.js';
import type { WalletStore } from './store.js';

export function prismaWalletStore(prisma: PrismaClient): WalletStore {
  return {
    verifiedWallets: (userId) => readVerifiedWallets(prisma, userId),
    context: (mints) => readHoldingContext(prisma, mints),
    async importedMints(userId, publicKey) {
      const rows = await prisma.position.findMany({
        where: { userId, walletPubkey: publicKey, source: 'wallet', status: 'OPEN' },
        select: { token: { select: { mint: true } } },
      });
      return new Set(rows.map((row) => row.token.mint));
    },
    tokenByMint: (mint) => prisma.token.findUnique({ where: { mint }, select: { id: true } }),
    count: (userId) => countOpenPositions(prisma, userId),
    async importPosition(userId, tokenId, publicKey, quantity) {
      const { row, created } = await upsertWalletPosition(prisma, {
        userId,
        tokenId,
        walletPubkey: publicKey,
        quantity,
        exitSizeUsd: await exitSizeFor(prisma, tokenId, quantity),
      });
      const price = await latestTokenPrice(prisma, tokenId);
      return { position: presentPosition(row, price?.priceUsd ?? null), created };
    },
  };
}
