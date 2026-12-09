import { GovernorMode, QueueName } from '@degenguard/shared';
import { z } from 'zod';

// TDD §6 admin endpoints. Times are ISO 8601 UTC; an unknown figure is null, never 0.
const percentiles = z.object({
  p50: z.number().nullable(),
  p95: z.number().nullable(),
  samples: z.number().int().min(0),
});
const latencyWindow = z.object({
  source: percentiles,
  processing: percentiles,
  delivery: percentiles,
});

export const adminStatusResponseSchema = z.object({
  generatedAt: z.iso.datetime(),
  dataMode: z.enum(['live', 'replay']),
  governorMode: z.enum(GovernorMode),
  credits: z.object({
    usedToday: z.number().min(0),
    dailyBudget: z.number().int().min(0),
  }),
  providers: z.array(
    z.object({
      provider: z.string(),
      calls: z.number().int().min(0),
      errors: z.number().int().min(0),
      rateLimited: z.number().int().min(0),
    }),
  ),
  queues: z.array(
    z.object({
      name: z.enum(QueueName),
      waiting: z.number().int().min(0),
      active: z.number().int().min(0),
      delayed: z.number().int().min(0),
      failed: z.number().int().min(0),
    }),
  ),
  lastRefresh: z.object({
    t1: z.iso.datetime().nullable(),
    t2: z.iso.datetime().nullable(),
    t3: z.iso.datetime().nullable(),
  }),
  latency: z.object({ h1: latencyWindow, h24: latencyWindow }),
  deadLetterCount: z.number().int().min(0),
});
export type AdminStatusResponse = z.output<typeof adminStatusResponseSchema>;

export const settingSchema = z.object({
  key: z.string(),
  valueType: z.enum(['bool', 'int', 'decimal', 'string', 'enum', 'json']),
  value: z.string(),
  allowedValues: z.array(z.string()),
  min: z.number().nullable(),
  max: z.number().nullable(),
  description: z.string(),
  updatedAt: z.iso.datetime(),
});
export type Setting = z.output<typeof settingSchema>;

export const settingsResponseSchema = z.object({ settings: z.array(settingSchema) });

/** A reason is required for every change (FR-CFG-03). */
export const patchSettingSchema = z.object({
  value: z.string().min(1).max(200),
  reason: z.string().trim().min(5).max(300),
});

export const deadLetterSchema = z.object({
  id: z.string(),
  queue: z.enum(QueueName),
  name: z.string(),
  failedReason: z.string(),
  attemptsMade: z.number().int().min(0),
  failedAt: z.iso.datetime().nullable(),
});
export type DeadLetter = z.output<typeof deadLetterSchema>;
export const deadLettersResponseSchema = z.object({ deadLetters: z.array(deadLetterSchema) });
