import { DEFAULT_SETTINGS } from '@degenguard/database';
import type { SystemStatusResponse } from '@degenguard/validation';
import { z } from 'zod';

export const TIER_INTERVAL_KEYS = {
  t1: 'tiers.t1_pool_refresh_s',
  t2: 'tiers.t2_pool_refresh_s',
  t3: 'tiers.t3_pool_refresh_s',
} as const;

const seconds = z.coerce.number().int().positive();

/** Stored settings win; a key that was never seeded uses its default. */
export function tierIntervals(
  rows: readonly { key: string; value: string }[],
): SystemStatusResponse['tierIntervals'] {
  const read = (key: string) =>
    seconds.parse(
      rows.find((row) => row.key === key)?.value ??
        DEFAULT_SETTINGS.find((setting) => setting.key === key)?.value,
    );

  return {
    t1: read(TIER_INTERVAL_KEYS.t1),
    t2: read(TIER_INTERVAL_KEYS.t2),
    t3: read(TIER_INTERVAL_KEYS.t3),
  };
}
