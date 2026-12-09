import { Severity } from '@degenguard/shared';

import type { PrismaClient } from './generated/prisma/client.js';

type SettingSeed = {
  key: string;
  valueType: 'bool' | 'int' | 'decimal' | 'string' | 'enum' | 'json';
  value: string;
  allowedValues?: string[];
  description: string;
};

const int = (key: string, value: number, description: string): SettingSeed => ({
  key,
  valueType: 'int',
  value: String(value),
  description,
});

const bool = (key: string, value: boolean, description: string): SettingSeed => ({
  key,
  valueType: 'bool',
  value: String(value),
  description,
});

// Keys and defaults: TDD §4.2. Methodology parameters never belong here (FR-CFG-04).
export const DEFAULT_SETTINGS: readonly SettingSeed[] = [
  int('cg.daily_credit_budget', 15000, 'CoinGecko credits allowed per UTC day'),
  {
    key: 'cg.rate_limit_fraction',
    valueType: 'decimal',
    value: '0.8',
    description: 'Share of the CoinGecko per-minute limit the app may use',
  },
  bool('cg.websocket_enabled', false, 'Use the CoinGecko WebSocket for tier 1 prices'),
  int('tiers.t1_cap', 10, 'Maximum tokens in monitoring tier 1'),
  int('tiers.t2_cap', 30, 'Maximum tokens in monitoring tier 2'),
  int('tiers.t3_cap', 30, 'Maximum tokens in monitoring tier 3'),
  int('tiers.t1_pool_refresh_s', 30, 'Tier 1 pool refresh interval in seconds'),
  int('tiers.t2_pool_refresh_s', 120, 'Tier 2 pool refresh interval in seconds'),
  int('tiers.t3_pool_refresh_s', 600, 'Tier 3 pool refresh interval in seconds'),
  int('discovery.megafilter_interval_min', 10, 'Minutes between Megafilter sweeps'),
  int('discovery.max_candidates_per_day', 200, 'Discovery candidates screened per day'),
  bool('ai.enabled', true, 'Allow AI explanations'),
  int('ai.user_requests_per_hour', 10, 'AI requests per user per hour'),
  int('ai.daily_token_budget', 2000000, 'AI tokens allowed per day across all users'),
  {
    key: 'telegram.default_min_severity',
    valueType: 'enum',
    value: 'high',
    allowedValues: [...Severity],
    description: 'Lowest severity sent to Telegram by default',
  },
  int('alerts.default_cooldown_min', 30, 'Default minutes between repeats of an alert'),
  int('guest.analyze_per_10min_per_ip', 5, 'Guest analyses per IP per 10 minutes'),
];

/** Inserts missing settings only, so values changed by an operator are kept. */
export async function seedSettings(prisma: PrismaClient): Promise<number> {
  const { count } = await prisma.systemSetting.createMany({
    data: DEFAULT_SETTINGS.map((setting) => ({ ...setting })),
    skipDuplicates: true,
  });
  return count;
}

/** The stored value, or the default for a key that was never seeded. */
export async function readNumberSetting(prisma: PrismaClient, key: string): Promise<number> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  const value = Number(row?.value ?? DEFAULT_SETTINGS.find((s) => s.key === key)?.value);
  if (!Number.isFinite(value)) throw new Error(`setting ${key} is not a number`);
  return value;
}

/** The stored value of a true/false setting, or its default for a key that was never seeded. */
export async function readBoolSetting(prisma: PrismaClient, key: string): Promise<boolean> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  const value = row?.value ?? DEFAULT_SETTINGS.find((s) => s.key === key)?.value;
  if (value !== 'true' && value !== 'false') throw new Error(`setting ${key} is not true or false`);
  return value === 'true';
}
