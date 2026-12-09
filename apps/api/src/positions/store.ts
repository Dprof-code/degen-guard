import type {
  CreatePosition,
  PatchPosition,
  PositionDetail,
  PositionView,
} from '@degenguard/validation';

/** What the position routes need from the database. Every call is scoped by the user. */
export type PositionStore = {
  tokenByMint: (mint: string) => Promise<{ id: string } | null>;
  /** Open positions the user has. */
  count: (userId: string) => Promise<number>;
  create: (userId: string, tokenId: string, input: CreatePosition) => Promise<PositionDetail>;
  list: (userId: string) => Promise<PositionView[]>;
  /** Null when the position is not this user's. */
  get: (userId: string, id: string) => Promise<PositionDetail | null>;
  /** Null when the position is not this user's or is closed. */
  update: (userId: string, id: string, patch: PatchPosition) => Promise<PositionDetail | null>;
  /** False when the position is not this user's or is already closed. */
  close: (userId: string, id: string) => Promise<boolean>;
};
