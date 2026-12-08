import { ErrorCode, GovernorMode } from '@degenguard/shared';
import { z } from 'zod';

// TDD §6.2
export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.enum(ErrorCode),
    message: z.string(),
    details: z.record(z.string(), z.unknown()),
    requestId: z.string(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

// TDD §6.11
export const healthResponseSchema = z.object({
  ok: z.boolean(),
  db: z.boolean(),
  redis: z.boolean(),
  workerHeartbeatAgeS: z.number().int().nonnegative().nullable(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const systemStatusResponseSchema = z.object({
  dataMode: z.enum(['live', 'replay']),
  governorMode: z.enum(GovernorMode),
  degraded: z.boolean(),
  // Pool refresh interval per tier, in seconds.
  tierIntervals: z.object({
    t1: z.number().int().positive(),
    t2: z.number().int().positive(),
    t3: z.number().int().positive(),
  }),
});
export type SystemStatusResponse = z.infer<typeof systemStatusResponseSchema>;
