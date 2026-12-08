import type { PrismaClient, Provider } from '@degenguard/database';

import { utcDay, type Usage, type UsageStore } from './governor.js';

export type SaveUsage = (day: string, usage: Usage) => Promise<unknown>;

export const saveCoinGeckoUsage =
  (prisma: PrismaClient): SaveUsage =>
  (day, usage) => {
    const key = { date: new Date(`${day}T00:00:00Z`), provider: 'coingecko' as const };
    return prisma.apiUsageDaily.upsert({
      where: { date_provider: key },
      create: { ...key, ...usage },
      update: usage,
    });
  };

/** Copies yesterday's and today's counters to the database. Safe to run repeatedly. */
export async function persistUsage(store: UsageStore, save: SaveUsage, now: number) {
  // Yesterday too, so the calls made after its last run are not lost.
  for (const day of [utcDay(now - 86_400_000), utcDay(now)]) {
    const usage = await store.read(day);
    if (usage.calls > 0) await save(day, usage);
  }
}

export type ProviderFailure = {
  provider: Provider;
  /** Path template such as `/onchain/networks/solana/pools/{pool}`, never a URL. */
  endpoint: string;
  kind: string;
  httpStatus?: number;
  message?: string;
};

export type LogProviderError = (failure: ProviderFailure) => Promise<unknown>;

export const logProviderError =
  (prisma: PrismaClient): LogProviderError =>
  (failure) =>
    prisma.providerError.create({ data: failure });
