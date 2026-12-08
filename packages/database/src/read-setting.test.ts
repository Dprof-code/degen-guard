import { describe, expect, it } from 'vitest';

import type { PrismaClient } from './generated/prisma/client.js';
import { readNumberSetting } from './settings.js';

const storing = (value: string | null) =>
  ({
    systemSetting: { findUnique: () => Promise.resolve(value === null ? null : { value }) },
  }) as unknown as PrismaClient;

describe('readNumberSetting', () => {
  it('prefers the stored value over the default', async () => {
    expect(await readNumberSetting(storing('5000'), 'cg.daily_credit_budget')).toBe(5000);
    expect(await readNumberSetting(storing(null), 'cg.daily_credit_budget')).toBe(15_000);
  });

  it('refuses a value that is not a number', async () => {
    await expect(readNumberSetting(storing('lots'), 'cg.daily_credit_budget')).rejects.toThrow(
      'cg.daily_credit_budget',
    );
  });
});
