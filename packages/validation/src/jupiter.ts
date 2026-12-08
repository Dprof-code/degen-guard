import { z } from 'zod';

// `GET /swap/v1/quote`, confirmed against fixtures/jupiter/verify. Amounts are in base units.
export const jupiterQuoteResponse = z.object({
  inputMint: z.string(),
  outputMint: z.string(),
  inAmount: z.string().regex(/^\d+$/),
  outAmount: z.string().regex(/^\d+$/),
  priceImpactPct: z.string().nullish(),
  routePlan: z
    .array(
      z.object({
        percent: z.number().nullish(),
        swapInfo: z.object({ label: z.string().nullish() }),
      }),
    )
    .min(1),
});

export const jupiterErrorResponse = z.object({ errorCode: z.string() });
