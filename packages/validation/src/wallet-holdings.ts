import { z } from 'zod';

import { positionSchema } from './positions.js';

// TDD §6.7. Quantities and values are decimal text; a price we do not have is null, never 0.
export const holdingsQuerySchema = z.object({ publicKey: z.string().min(32).max(44).optional() });

export const holdingSchema = z.object({
  mint: z.string(),
  symbol: z.string().nullable(),
  quantity: z.string(),
  valueUsd: z.string().nullable(),
  priced: z.boolean(),
  /** True when the user already tracks this token from this wallet. */
  imported: z.boolean(),
});
export type Holding = z.output<typeof holdingSchema>;

export const walletHoldingsSchema = z.object({
  publicKey: z.string(),
  /** True when the chain could not be read: the list is then empty because it is unknown. */
  unavailable: z.boolean(),
  /** How many tokens the wallet holds in all; `holdings` shows the first of them. */
  total: z.number().int().min(0),
  holdings: z.array(holdingSchema),
});

export const walletHoldingsResponseSchema = z.object({ wallets: z.array(walletHoldingsSchema) });

export const IMPORT_MAX_MINTS = 10;

export const importHoldingsSchema = z.object({
  publicKey: z.string().min(32).max(44),
  mints: z.array(z.string()).min(1).max(IMPORT_MAX_MINTS),
});

export const SkipReason = ['not_held', 'not_supported', 'unavailable', 'limit'] as const;

export const importHoldingsResponseSchema = z.object({
  positions: z.array(positionSchema),
  skipped: z.array(z.object({ mint: z.string(), reason: z.enum(SkipReason) })),
});
export type ImportHoldingsResponse = z.output<typeof importHoldingsResponseSchema>;
