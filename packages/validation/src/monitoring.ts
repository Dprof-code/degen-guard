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

const BASE58_MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** A replay run of a scenario file, or of a recording as it was. Exactly one of the two. */
export const startReplayJobSchema = z
  .object({
    scenario: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]*$/)
      .optional(),
    mint: z.string().regex(BASE58_MINT).optional(),
    speed: z.number().positive().max(100).optional(),
  })
  .refine((job) => (job.scenario === undefined) !== (job.mint === undefined), {
    error: 'Give either a scenario or a mint',
  });

export const stopReplayJobSchema = z.object({ simMint: z.string().startsWith('SIM-') });

/** What the admin API queues: the id of a `replay_runs` row, which holds the rest. */
export const replayRunJobSchema = z.object({ runId: z.uuid() });

/** `screen-candidate` job data: IDs, not payloads. */
export const screenCandidateJobSchema = z.object({ candidateId: z.uuid() });
