import { describe, expect, it } from 'vitest';

import { createPositionSchema, patchPositionSchema } from './positions.js';

const base = { mint: 'So11111111111111111111111111111111111111112', quantity: '1500' };

describe('createPositionSchema', () => {
  it('takes a quantity alone, with no entry price', () => {
    const parsed = createPositionSchema.parse(base);
    expect(parsed.entryPriceUsd).toBeUndefined();
  });

  it('takes an entry price, a date and a note', () => {
    const parsed = createPositionSchema.parse({
      ...base,
      entryPriceUsd: '0.0025',
      openedAt: '2026-12-01T10:00:00.000Z',
      note: '  first buy ',
    });
    expect(parsed).toMatchObject({ entryPriceUsd: '0.0025', note: 'first buy' });
  });

  it.each([
    '0',
    '-1',
    '1e5',
    'abc',
    '',
    '1,5',
    ' 5',
    '0.',
    '.5',
    '1.0000000000000000001',
    '123456789012345678901',
  ])('refuses a quantity of %j', (quantity) => {
    expect(createPositionSchema.safeParse({ ...base, quantity }).success).toBe(false);
  });

  it('refuses an entry price of zero, since zero is not "unknown"', () => {
    expect(createPositionSchema.safeParse({ ...base, entryPriceUsd: '0' }).success).toBe(false);
    expect(createPositionSchema.safeParse({ ...base, entryPriceUsd: null }).success).toBe(true);
  });

  it('refuses a long note and a bad date', () => {
    expect(createPositionSchema.safeParse({ ...base, note: 'x'.repeat(501) }).success).toBe(false);
    expect(createPositionSchema.safeParse({ ...base, openedAt: 'yesterday' }).success).toBe(false);
  });
});

describe('patchPositionSchema', () => {
  it('lets the entry price, date and note be cleared', () => {
    expect(patchPositionSchema.parse({ entryPriceUsd: null, openedAt: null, note: null })).toEqual({
      entryPriceUsd: null,
      openedAt: null,
      note: null,
    });
  });

  it('needs at least one field, and keeps the same number rules', () => {
    expect(patchPositionSchema.safeParse({}).success).toBe(false);
    expect(patchPositionSchema.safeParse({ quantity: '0' }).success).toBe(false);
    expect(patchPositionSchema.safeParse({ quantity: '12.5' }).success).toBe(true);
  });
});
