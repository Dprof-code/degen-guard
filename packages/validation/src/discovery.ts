import { Severity } from '@degenguard/shared';
import { z } from 'zod';

// TDD §6.6. A score or figure the provider did not give is null, never zero.

export const FeedTab = ['all', 'emerging', 'momentum', 'liquidity_growth', 'established'] as const;
export type FeedTab = (typeof FeedTab)[number];

export const FeedSort = ['entry', 'safety', 'liquidity', 'volume_growth', 'recent'] as const;
export type FeedSort = (typeof FeedSort)[number];

const bool = z.enum(['true', 'false']).transform((value) => value === 'true');
const num = z.coerce.number();

export const feedQuerySchema = z.object({
  tab: z.enum(FeedTab).default('all'),
  sort: z.enum(FeedSort).default('entry'),
  // Critical risks are hidden unless the reader turns this off.
  hideCritical: bool.default(true),
  minLiquidityUsd: num.min(0).optional(),
  minVolume24hUsd: num.min(0).optional(),
  minEntry: num.min(0).max(100).optional(),
  minSafety: num.min(0).max(100).optional(),
  cursor: z.string().max(300).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type FeedQuery = z.output<typeof feedQuerySchema>;

export const screenerQuerySchema = feedQuerySchema.extend({
  poolAgeMinH: num.min(0).optional(),
  poolAgeMaxH: num.min(0).optional(),
  maxLiqDrawdown6hPct: num.min(0).max(100).optional(),
  volumeTrend: z.enum(['positive']).optional(),
  launchpad: z.enum(['include', 'exclude', 'only']).default('include'),
});
export type ScreenerQuery = z.output<typeof screenerQuerySchema>;

const scoreValue = z.number().int().min(0).max(100).nullable();

export const feedRowSchema = z.object({
  mint: z.string(),
  symbol: z.string().nullable(),
  name: z.string().nullable(),
  imageUrl: z.string().nullable().optional(),
  scores: z.object({ entry: scoreValue, safety: scoreValue, exitability: scoreValue }),
  labels: z.object({
    entry: z.string().nullable(),
    safety: z.string().nullable(),
    exitability: z.string().nullable(),
  }),
  /** "Strong momentum · High risk" when Entry is strong and Safety is weak; else null. */
  tradeOff: z.string().nullable(),
  /** False for a trade-off token: it is never presented as a top pick. */
  topPick: z.boolean(),
  /** True when a critical flag applies. Shown only when `hideCritical=false`. */
  critical: z.boolean(),
  topFlag: z
    .object({ code: z.string(), severity: z.enum(Severity), message: z.string() })
    .nullable(),
  liquidityUsd: z.string().nullable(),
  volume24hUsd: z.string().nullable(),
  poolAgeHours: z.number().nullable(),
  liquidityChange6hPct: z.number().nullable(),
  onLaunchpad: z.boolean().nullable(),
  asOf: z.string().nullable(),
});
export type FeedRow = z.output<typeof feedRowSchema>;

export const feedResponseSchema = z.object({
  data: z.array(feedRowSchema),
  meta: z.object({
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
    updatedEvery: z.string(),
  }),
});
export type FeedResponse = z.output<typeof feedResponseSchema>;
