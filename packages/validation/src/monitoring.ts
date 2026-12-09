import { RefreshKind, Tier } from '@degenguard/shared';
import { z } from 'zod';

// Queue job data carries IDs, never payloads (MONITORING §5).
export const refreshJobSchema = z.object({ tier: z.union(Tier.map((tier) => z.literal(tier))) });

export const scoreJobSchema = z.object({
  mint: z.string(),
  /** The kinds of data the refresh that asked for this score had just fetched. */
  fresh: z.array(z.enum(RefreshKind)).min(1),
});
export type ScoreJob = z.infer<typeof scoreJobSchema>;
