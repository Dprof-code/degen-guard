import { Severity } from '@degenguard/shared';
import { z } from 'zod';

// TDD §6.7. A token's scores are null until it has been analyzed; missing is never zero.
export const watchedTokenSchema = z.object({
  mint: z.string(),
  symbol: z.string().nullable(),
  name: z.string().nullable(),
  imageUrl: z.string().nullable().optional(),
  scores: z.object({
    entry: z.number().nullable(),
    safety: z.number().nullable(),
    exitability: z.number().nullable(),
  }),
  asOf: z.string().nullable(),
  isSimulated: z.boolean(),
  // Filled in by the risk engine (Task 3.7) and the tier assigner (Task 3.6).
  latestFlag: z.object({ code: z.string(), severity: z.enum(Severity) }).nullable(),
  tier: z.number().int().nullable(),
});
export type WatchedToken = z.infer<typeof watchedTokenSchema>;

export const watchlistSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  tokens: z.array(watchedTokenSchema),
});
export type Watchlist = z.infer<typeof watchlistSchema>;

export const watchlistsResponseSchema = z.object({ data: z.array(watchlistSchema) });

const name = z.string().trim().min(1).max(40);
export const watchlistNameSchema = z.object({ name });

export const addWatchedTokenSchema = z.object({
  mint: z.string().trim(),
  createDefaultAlert: z.boolean().default(true),
});

export const addWatchedTokenResponseSchema = z.object({
  watchlistToken: z.object({ mint: z.string(), addedAt: z.string() }),
  defaultAlertId: z.string().nullable(),
});
