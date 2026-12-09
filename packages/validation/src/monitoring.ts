import { RefreshKind, Tier } from '@degenguard/shared';
import { z } from 'zod';

// Queue job data carries IDs, never payloads (MONITORING §5).
export const refreshJobSchema = z.object({ tier: z.union(Tier.map((tier) => z.literal(tier))) });

export const scoreJobSchema = z.object({
  mint: z.string(),
  /** The kinds of data the refresh that asked for this score had just fetched. */
  fresh: z.array(z.enum(RefreshKind)).min(1),
  /** True when the refresh was the confirmation fetch of a risk rule candidate. */
  confirm: z.boolean().default(false),
});
export type ScoreJob = z.infer<typeof scoreJobSchema>;

export const evaluateJobSchema = z.object({
  mint: z.string(),
  /** True when this follows a confirmation fetch (MONITORING §7). */
  confirming: z.boolean().default(false),
});

export const confirmJobSchema = z.object({ mint: z.string() });

export const fanoutJobSchema = z.object({
  riskEventId: z.string(),
  kind: z.enum(['opened', 'escalated', 'resolved']),
});

export const evaluateAlertsJobSchema = z.object({ mint: z.string() });
