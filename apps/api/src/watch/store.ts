import type { Severity } from '@degenguard/shared';
import type { Watchlist } from '@degenguard/validation';

/** What the watchlist routes need from the database. Every call is scoped by the user. */
export type WatchStore = {
  /** Creates the user's first list when they have none. */
  ensureDefaultList: (userId: string) => Promise<void>;
  lists: (userId: string) => Promise<Watchlist[]>;
  listCount: (userId: string) => Promise<number>;
  createList: (userId: string, name: string) => Promise<Watchlist>;
  /** Null when the list is not this user's. */
  renameList: (userId: string, listId: string, name: string) => Promise<Watchlist | null>;
  deleteList: (userId: string, listId: string) => Promise<boolean>;
  /** Null when the list is not this user's. */
  listInfo: (userId: string, listId: string) => Promise<{ tokenCount: number } | null>;
  tokenByMint: (mint: string) => Promise<{ id: string } | null>;
  /** False when the token was already on the list. */
  addToken: (listId: string, tokenId: string) => Promise<{ added: boolean; addedAt: Date }>;
  removeToken: (userId: string, listId: string, mint: string) => Promise<boolean>;
  alertCount: (userId: string) => Promise<number>;
  /** The user's live default alert for the token, if there is one. */
  findSafetyAlert: (userId: string, tokenId: string) => Promise<string | null>;
  createSafetyAlert: (userId: string, tokenId: string, minSeverity: Severity) => Promise<string>;
  /** Deletes default alerts for tokens the user no longer has on any list. */
  retireOrphanSafetyAlerts: (userId: string) => Promise<void>;
};
