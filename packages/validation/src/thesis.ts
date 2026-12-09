import { ThesisState } from '@degenguard/shared';
import { z } from 'zod';

// SCORING §7. Prices are decimal strings.
export const thesisSchema = z.object({
  state: z.enum(ThesisState),
  /** Why there is no setup, or why it ended. */
  reasons: z.array(z.string()),
  entryZone: z
    .object({ low: z.string(), high: z.string(), note: z.string().optional() })
    .nullable(),
  rationale: z.array(
    z.object({ kind: z.enum(['factor', 'flag']), code: z.string(), text: z.string() }),
  ),
  /** `met` is null while the input is missing. */
  confirmations: z.array(
    z.object({ key: z.string(), label: z.string(), met: z.boolean().nullable() }),
  ),
  invalidations: z.array(z.object({ key: z.string(), label: z.string() })),
  referenceLevels: z.array(z.object({ label: z.string(), priceUsd: z.string() })),
  /** What the setup is measured against. null when there is no setup. */
  baseline: z
    .object({
      entry: z.number(),
      liquidityUsd: z.string().nullable(),
      swingLowUsd: z.string(),
      warningFlags: z.array(z.string()),
    })
    .nullable(),
  /** Evaluations in a row with Entry below the invalidation level. */
  lowEntryStreak: z.number().int().min(0),
  createdAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  scoringVersion: z.string(),
});

export type Thesis = z.infer<typeof thesisSchema>;
