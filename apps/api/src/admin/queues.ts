import { QueueName } from '@degenguard/shared';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';

import type { DeadLetters } from './store.js';

const FAILED_LIMIT = 100;

/** The same queues the worker runs, opened here only to look at them and retry or remove jobs. */
export const openQueues = (connection: Redis) =>
  Object.fromEntries(QueueName.map((name) => [name, new Queue(name, { connection })])) as Record<
    QueueName,
    Queue
  >;

/** Dead letters are jobs left failed in a queue; an id is `<queue>:<job id>`. */
export function bullDeadLetters(queues: Record<QueueName, Queue>): DeadLetters {
  const find = async (id: string) => {
    const split = id.indexOf(':');
    const name = QueueName.find((n) => n === id.slice(0, split));
    if (split < 0 || !name) return null;
    return (await queues[name].getJob(id.slice(split + 1))) ?? null;
  };

  return {
    async depths() {
      return Promise.all(
        QueueName.map(async (name) => {
          const c = await queues[name].getJobCounts('waiting', 'active', 'delayed', 'failed');
          return {
            name,
            waiting: c['waiting'] ?? 0,
            active: c['active'] ?? 0,
            delayed: c['delayed'] ?? 0,
            failed: c['failed'] ?? 0,
          };
        }),
      );
    },
    async list() {
      const perQueue = await Promise.all(
        QueueName.map(async (name) =>
          (await queues[name].getFailed(0, FAILED_LIMIT - 1)).map((job) => ({
            id: `${name}:${job.id ?? ''}`,
            queue: name,
            name: job.name,
            failedReason: job.failedReason,
            attemptsMade: job.attemptsMade,
            failedAt: job.finishedOn === undefined ? null : new Date(job.finishedOn).toISOString(),
          })),
        ),
      );
      return perQueue.flat().sort((a, b) => (b.failedAt ?? '').localeCompare(a.failedAt ?? ''));
    },
    async retry(id) {
      const job = await find(id);
      if (!job) return false;
      await job.retry();
      return true;
    },
    async discard(id) {
      const job = await find(id);
      if (!job) return false;
      await job.remove();
      return true;
    },
  };
}
