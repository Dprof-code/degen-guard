import { TELEGRAM_UPDATE_JOB } from '@degenguard/shared';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';

/** Webhook updates go to the worker, which answers the user. The API never calls Telegram. */
export function createTelegramQueue(connection: Redis) {
  const queue = new Queue('notifications', { connection });
  return {
    queue,
    enqueue: (update: { update_id: number }) =>
      queue.add(
        TELEGRAM_UPDATE_JOB,
        { update },
        {
          // Telegram resends an update it did not get a 200 for; one id keeps it to one job.
          // BullMQ ids cannot contain ":".
          jobId: `${TELEGRAM_UPDATE_JOB}-${String(update.update_id)}`,
          priority: 1,
          attempts: 3,
          backoff: { type: 'exponential', delay: 2_000 },
          removeOnComplete: true,
          removeOnFail: 100,
        },
      ),
  };
}
