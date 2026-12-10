import { DexType, ExitMethod, FlagCode, Severity, TokenProgram } from '@degenguard/shared';
import { z } from 'zod';

import { scoreResultSchema } from './score.js';
import { thesisSchema } from './thesis.js';

const sizeUsd = z
  .string()
  .regex(/^\d{1,7}(\.\d{1,2})?$/)
  .refine((value) => Number(value) >= 10 && Number(value) <= 1_000_000, {
    error: 'Must be between 10 and 1,000,000',
  });

export const analyzeRequestSchema = z.object({
  mint: z.string(),
  positionSizeUsd: sizeUsd.optional(),
});

export const analyzeJobSchema = z.object({ mint: z.string(), positionSizeUsd: sizeUsd });

const text = z.string().nullable();
const number = z.number().nullable();

export const exitSchema = z.object({
  positionSizeUsd: z.string(),
  estimatedLossPct: number,
  estimatedReceiveUsd: text,
  maxSizeForLossPct3: text,
  method: z.enum(ExitMethod),
  observedAt: z.string(),
  note: z.string().optional(),
});

/** GET /tokens/{mint}/exitability */
export const exitabilityQuerySchema = z.object({ sizeUsd: sizeUsd.optional() });
export const exitabilityResponseSchema = z.object({
  exitability: scoreResultSchema,
  exit: exitSchema.nullable(),
});

/** TDD §6.5 */
export const analysisResponseSchema = z.object({
  token: z.object({
    mint: z.string(),
    symbol: text,
    name: text,
    decimals: number,
    program: z.enum(TokenProgram).nullable(),
    imageUrl: z.string().nullable().optional(),
    isSimulated: z.boolean(),
  }),
  primaryPool: z.object({
    address: z.string(),
    dex: text,
    dexType: z.enum(DexType),
    quote: z.string(),
    createdAt: text,
  }),
  market: z.object({
    priceUsd: text,
    liquidityUsd: text,
    volume24hUsd: text,
    priceChange: z.object({ m15: number, h1: number, h6: number, h24: number }),
    fdvUsd: text,
    poolAgeHours: number,
  }),
  scores: z.object({
    entry: scoreResultSchema,
    safety: scoreResultSchema,
    exitability: scoreResultSchema,
  }),
  exit: exitSchema.nullable(),
  summary: z.string(),
  thesis: thesisSchema,
  flags: z.array(
    z.object({ code: z.enum(FlagCode), severity: z.enum(Severity), message: z.string() }),
  ),
  references: z.object({
    gtScore: number,
    gtScoreDetails: z.record(z.string(), number).nullable(),
  }),
  freshness: z.object({
    oldestInputAgeSeconds: number,
    staleInputs: z.array(z.string()),
    updatedEvery: z.string(),
  }),
  missing: z.array(z.object({ key: z.string(), reason: z.string() })),
  sources: z.array(
    z.object({ provider: z.string(), endpoint: z.string(), observedAt: z.string() }),
  ),
  asOf: z.string(),
  isSimulated: z.boolean(),
});
export type AnalysisResponse = z.infer<typeof analysisResponseSchema>;

export const analysisPendingSchema = z.object({
  status: z.literal('PENDING'),
  pollUrl: z.string(),
});

/** What the worker leaves in Redis for the API. */
export const analysisOutcomeSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('ok'), analysis: analysisResponseSchema }),
  z.object({ outcome: z.literal('not_supported') }),
  z.object({ outcome: z.literal('unavailable') }),
  z.object({ outcome: z.literal('budget_exhausted') }),
]);
export type AnalysisOutcome = z.infer<typeof analysisOutcomeSchema>;
