// Wallet holdings (PRD §8.3, FR-WATCH-06/07). A wallet counts only when the user proved they own
// it with a signature, at sign-in or when linking: that is an identity with provider `wallet`.
import { Prisma, type PrismaClient } from './generated/prisma/client.js';
import { latestTokenPrice } from './positions.js';

/** The public keys of the user's signature-verified wallets. */
export async function readVerifiedWallets(prisma: PrismaClient, userId: string): Promise<string[]> {
  const rows = await prisma.authIdentity.findMany({
    where: { userId, provider: 'wallet' },
    orderBy: { verifiedAt: 'asc' },
    select: { subject: true },
  });
  return rows.map((row) => row.subject);
}

export type HoldingContext = {
  tokenId: string;
  symbol: string | null;
  /** Null when we hold no price for the token: the holding is then shown as unpriced. */
  priceUsd: string | null;
  priceObservedAt: Date | null;
};

/**
 * What we already know about the mints a wallet holds. Tokens we never analyzed are absent and
 * so unpriced; looking up a price for every token in a wallet is not done (DECISIONS D-212).
 */
export async function readHoldingContext(
  prisma: PrismaClient,
  mints: string[],
): Promise<Map<string, HoldingContext>> {
  const tokens = await prisma.token.findMany({
    where: { mint: { in: mints }, isSimulated: false },
    select: { id: true, mint: true, symbol: true },
  });
  const found = await Promise.all(
    tokens.map(async (token) => {
      const price = await latestTokenPrice(prisma, token.id);
      return [
        token.mint,
        {
          tokenId: token.id,
          symbol: token.symbol,
          priceUsd: price?.priceUsd ?? null,
          priceObservedAt: price?.observedAt ?? null,
        },
      ] as const;
    }),
  );
  return new Map(found);
}

/**
 * Imports a held token as a wallet position with no entry price (FR-WATCH-07). Importing again
 * updates the quantity of the open position for that wallet and token instead of adding another.
 */
export async function upsertWalletPosition(
  prisma: PrismaClient,
  input: {
    userId: string;
    tokenId: string;
    walletPubkey: string;
    quantity: string;
    exitSizeUsd: string | null;
  },
) {
  const include = {
    token: { select: { mint: true, symbol: true, name: true, imageUrl: true } },
  } as const;
  const existing = await prisma.position.findFirst({
    where: {
      userId: input.userId,
      tokenId: input.tokenId,
      walletPubkey: input.walletPubkey,
      source: 'wallet',
      status: 'OPEN',
    },
    select: { id: true },
  });
  if (existing) {
    const row = await prisma.position.update({
      where: { id: existing.id },
      data: { quantity: new Prisma.Decimal(input.quantity), exitSizeUsd: input.exitSizeUsd },
      include,
    });
    return { row, created: false };
  }
  const row = await prisma.position.create({
    data: {
      userId: input.userId,
      tokenId: input.tokenId,
      source: 'wallet',
      walletPubkey: input.walletPubkey,
      quantity: new Prisma.Decimal(input.quantity),
      // Never invented: PnL stays hidden until the person adds what they paid.
      entryPriceUsd: null,
      exitSizeUsd: input.exitSizeUsd,
    },
    include,
  });
  return { row, created: true };
}
