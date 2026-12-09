import type { HoldingContext } from '@degenguard/database';
import type { PositionView } from '@degenguard/validation';

/** What the wallet holdings routes need from the database. Every call is scoped by the user. */
export type WalletStore = {
  /** Public keys the user proved they own with a signature. */
  verifiedWallets: (userId: string) => Promise<string[]>;
  /** Known tokens only; others are absent and so unpriced. */
  context: (mints: string[]) => Promise<Map<string, HoldingContext>>;
  /** Mints the user already tracks from this wallet. */
  importedMints: (userId: string, publicKey: string) => Promise<Set<string>>;
  tokenByMint: (mint: string) => Promise<{ id: string } | null>;
  /** Open positions the user has. */
  count: (userId: string) => Promise<number>;
  /** A new wallet position with no entry price, or the existing one with its quantity updated. */
  importPosition: (
    userId: string,
    tokenId: string,
    publicKey: string,
    quantity: string,
  ) => Promise<{ position: PositionView; created: boolean }>;
};
