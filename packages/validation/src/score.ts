import { DataSource, DataStatus, ExitMethod, ScoreKind, ScoreStatus } from '@degenguard/shared';
import { z } from 'zod';

// SCORING §9. Scores are 0–100; coverage and confidence are 0–1.
const score = z.number().min(0).max(100);
const fraction = z.number().min(0).max(1);

export const scoreInputSchema = z.object({
  key: z.string(),
  raw: z.union([z.number(), z.string()]).nullable(),
  sub: score.nullable(),
  status: z.enum(DataStatus),
  source: z.enum(DataSource),
  observedAt: z.string().nullable(),
});

export const scoreFactorSchema = z.object({
  code: z.string(),
  name: z.string(),
  weight: z.number().positive(),
  value: score.nullable(),
  contribution: score.nullable(),
  coverage: fraction,
  inputs: z.array(scoreInputSchema),
});

export const confidenceLabelSchema = z.enum(['high', 'medium', 'low']);

export const scoreResultSchema = z.object({
  kind: z.enum(ScoreKind),
  value: score.int().nullable(),
  status: z.enum(ScoreStatus),
  label: z.string(),
  /** The plain sentence of SCORING §8. */
  summary: z.string().optional(),
  confidence: z.object({ value: fraction, label: confidenceLabelSchema }),
  coverage: fraction,
  factors: z.array(scoreFactorSchema),
  overrides: z.array(
    // `from` is null only when a rule sets a score that had no estimate (OV-2).
    z.object({ code: z.string(), from: score.nullable(), to: score, reason: z.string() }),
  ),
  flags: z.array(z.string()),
  method: z.enum(ExitMethod).optional(),
  positionSizeUsd: z.number().positive().optional(),
  scoringVersion: z.string(),
  asOf: z.iso.datetime(),
});

export type ScoreInput = z.infer<typeof scoreInputSchema>;
export type ScoreFactor = z.infer<typeof scoreFactorSchema>;
export type ScoreResult = z.infer<typeof scoreResultSchema>;
