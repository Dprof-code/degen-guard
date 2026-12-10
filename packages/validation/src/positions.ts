import { z } from 'zod';

// TDD §6.7, PRD §8.2. Quantities and prices travel as decimal strings; money is never a float.
// Up to 20 whole digits and 18 decimals, matching the database columns.
export const decimalString = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,19})(?:\.\d{1,18})?$/, 'Enter a plain number, such as 1500 or 0.0025');

const positive = decimalString.refine((value) => Number(value) > 0, 'Enter a number above zero');
const note = z.string().trim().max(500);

export const createPositionSchema = z.object({
  mint: z.string(),
  quantity: positive,
  /** What was paid per token, in USD. Leave it out when unknown: no profit or loss is shown then. */
  entryPriceUsd: positive.nullish(),
  openedAt: z.iso.datetime().nullish(),
  note: note.nullish(),
});
export type CreatePosition = z.output<typeof createPositionSchema>;

export const patchPositionSchema = z
  .object({
    quantity: positive,
    entryPriceUsd: positive.nullable(),
    openedAt: z.iso.datetime().nullable(),
    note: note.nullable(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Send at least one field to change');
export type PatchPosition = z.output<typeof patchPositionSchema>;

export const positionSchema = z.object({
  id: z.uuid(),
  mint: z.string(),
  symbol: z.string().nullable(),
  name: z.string().nullable(),
  imageUrl: z.string().nullable().optional(),
  source: z.enum(['manual', 'wallet']),
  quantity: z.string(),
  entryPriceUsd: z.string().nullable(),
  openedAt: z.iso.datetime().nullable(),
  note: z.string().nullable(),
  status: z.enum(['OPEN', 'CLOSED']),
  /** The USD size exit quotes are made for; null until a price is known. */
  exitSizeUsd: z.string().nullable(),
  createdAt: z.iso.datetime(),
  /** Today's price and value; null while we hold no price for the token. */
  priceUsd: z.string().nullable(),
  valueUsd: z.string().nullable(),
  /** Null unless the entry price is known: profit and loss are never guessed. */
  pnl: z.object({ usd: z.string(), pct: z.number() }).nullable(),
});
export type PositionView = z.output<typeof positionSchema>;

export const positionDetailSchema = positionSchema.extend({
  priceObservedAt: z.iso.datetime().nullable(),
  /** The latest sell estimate for exactly this position's size; null until one exists. */
  exit: z
    .object({
      sizeUsd: z.string(),
      estimatedLossPct: z.number().nullable(),
      estimatedReceiveUsd: z.string().nullable(),
      method: z.string(),
      observedAt: z.iso.datetime(),
    })
    .nullable(),
  exitability: z
    .object({ value: z.number().int().nullable(), label: z.string(), asOf: z.iso.datetime() })
    .nullable(),
});
export type PositionDetail = z.output<typeof positionDetailSchema>;

export const positionsResponseSchema = z.object({ data: z.array(positionSchema) });
