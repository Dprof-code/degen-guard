import {
  ALERT_JOBS,
  MONITORING_JOBS,
  RefreshKind,
  schedulerId,
  Tier,
  TIER_SCHEDULE,
  type QueueName,
} from '@degenguard/shared';
import type { Queue } from 'bullmq';

type Queues = Record<QueueName, Queue>;

/** Priority per tier on the market-data queue (MONITORING §6): tier 1 first. */
const PRIORITY: Record<Tier, number> = { 1: 2, 2: 3, 3: 4 };

/**
 * Registers every repeating job. Each has a stable id made of its kind and tier, so running
 * this again (after a restart, or with a changed interval) updates a schedule in place
 * instead of adding a second one.
 */
export async function registerSchedulers(
  queues: Queues,
  poolIntervalsS: Record<Tier, number>,
): Promise<string[]> {
  const ids: string[] = [];

  await queues.maintenance.upsertJobScheduler(
    MONITORING_JOBS.assignTiers,
    { every: 60_000 },
    {
      name: MONITORING_JOBS.assignTiers,
      opts: { priority: 7, attempts: 2, removeOnComplete: true, removeOnFail: 100 },
    },
  );
  ids.push(MONITORING_JOBS.assignTiers);

  // Alert events nobody touched for 24 hours expire (MONITORING §10).
  await queues.maintenance.upsertJobScheduler(
    ALERT_JOBS.expireAlertEvents,
    { every: 600_000 },
    {
      name: ALERT_JOBS.expireAlertEvents,
      opts: { priority: 7, attempts: 2, removeOnComplete: true, removeOnFail: 100 },
    },
  );
  ids.push(ALERT_JOBS.expireAlertEvents);

  for (const tier of Tier) {
    for (const kind of RefreshKind) {
      const every = kind === 'pools' ? poolIntervalsS[tier] : TIER_SCHEDULE[tier][kind];
      if (every === null) continue;
      const id = schedulerId(kind, tier);
      await queues['market-data'].upsertJobScheduler(
        id,
        { every: every * 1000 },
        {
          name: MONITORING_JOBS.refresh[kind],
          data: { tier },
          opts: {
            priority: PRIORITY[tier],
            // MONITORING §6: three attempts, 2 s then 8 s then 30 s with jitter.
            attempts: 3,
            backoff: { type: 'exponential', delay: 2000, jitter: 0.3 },
            removeOnComplete: true,
            removeOnFail: 100,
          },
        },
      );
      ids.push(id);
    }
  }
  return ids;
}
