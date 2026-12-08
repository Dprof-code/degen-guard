import { z } from 'zod';

// `getAccountInfo` with jsonParsed encoding, confirmed against fixtures/solana/verify.

/** A parsed mint account. Anything else (wallet, token account) fails to parse. */
export const solanaMintAccountSchema = z.object({
  data: z.object({
    program: z.enum(['spl-token', 'spl-token-2022']),
    parsed: z.object({
      type: z.literal('mint'),
      info: z.object({
        decimals: z.number().int().min(0),
        supply: z.string(),
        mintAuthority: z.string().nullable(),
        freezeAuthority: z.string().nullable(),
        extensions: z
          .array(z.object({ extension: z.string(), state: z.unknown().optional() }))
          .optional(),
      }),
    }),
  }),
});

export const solanaAccountInfoResponse = z.object({
  result: z.object({ value: z.unknown() }),
});

// The Token-2022 extensions that change what a holder can do.
export const permanentDelegateState = z.object({ delegate: z.string().nullable() });
export const transferHookState = z.object({ programId: z.string().nullable() });
const transferFee = z.object({ transferFeeBasisPoints: z.number().int().min(0) });
export const transferFeeState = z.object({
  olderTransferFee: transferFee,
  newerTransferFee: transferFee,
});
