import { z } from 'zod';

export const scenarioInfoSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  tokenLabel: z.string().nullable(),
  /** The scenario's own speed, used when the start request gives none. */
  speed: z.number(),
  steps: z.number().int(),
});
export type ScenarioInfo = z.output<typeof scenarioInfoSchema>;

export const replayRunSchema = z.object({
  id: z.uuid(),
  scenario: z.string(),
  status: z.enum(['STARTING', 'RUNNING', 'STOPPED', 'FAILED']),
  speed: z.number(),
  /** True when steps change the data; false for a recording played as it was. */
  simulated: z.boolean(),
  mint: z.string().nullable(),
  simMint: z.string().nullable(),
  targetUserId: z.uuid().nullable(),
  error: z.string().nullable(),
  startedAt: z.iso.datetime(),
  stoppedAt: z.iso.datetime().nullable(),
  purgedAt: z.iso.datetime().nullable(),
});
export type ReplayRunView = z.output<typeof replayRunSchema>;

/** TDD §6: speed 1 to 20; the alerts go to `targetUserId`, or to the admin who started it. */
export const startReplayBodySchema = z.object({
  speed: z.number().min(1).max(20).optional(),
  targetUserId: z.uuid().optional(),
});
