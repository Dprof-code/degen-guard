import {
  listSettings,
  readLastRefreshByTier,
  readLatency,
  readUsageToday,
  updateSetting,
  writeAudit,
  type PrismaClient,
} from '@degenguard/database';

import type { AdminStore } from './store.js';

export function prismaAdminStore(prisma: PrismaClient): AdminStore {
  return {
    settings: () => listSettings(prisma),
    updateSetting: (input) => updateSetting(prisma, input),
    usageToday: (now) => readUsageToday(prisma, now),
    latency: (now, windowMs) => readLatency(prisma, now, windowMs),
    lastRefresh: () => readLastRefreshByTier(prisma),
    audit: (event) => writeAudit(prisma, event),
  };
}
