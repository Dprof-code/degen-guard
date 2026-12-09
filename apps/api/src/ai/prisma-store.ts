import {
  findInsight,
  readAlertEventSource,
  readTokenSource,
  saveInsight,
  type PrismaClient,
} from '@degenguard/database';
import { insightBodySchema } from '@degenguard/validation';

import type { InsightStore } from './store.js';

export function prismaInsightStore(prisma: PrismaClient): InsightStore {
  return {
    alertEventSource: (userId, eventId) => readAlertEventSource(prisma, eventId, userId),
    tokenSource: (mint, scoreKind) => readTokenSource(prisma, mint, scoreKind),
    async find(key) {
      const row = await findInsight(prisma, key);
      if (!row) return null;
      // A stored body that no longer fits the schema is treated as absent, so it is made again.
      const body = insightBodySchema.safeParse(row.bodyJson);
      if (!body.success) return null;
      return {
        body: body.data,
        origin: row.origin === 'model' ? 'model' : 'fallback',
        model: row.model,
        promptVersion: row.promptVersion,
        createdAt: row.createdAt,
      };
    },
    async save(insight) {
      await saveInsight(prisma, insight);
    },
  };
}
