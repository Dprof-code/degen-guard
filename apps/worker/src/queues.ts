import { QueueName } from '@degenguard/shared';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';

export type Queues = Record<QueueName, Queue>;

/** One BullMQ queue per name in MONITORING §6, sharing a connection. */
export function createQueues(connection: Redis): Queues {
  return Object.fromEntries(
    QueueName.map((name) => [name, new Queue(name, { connection })]),
  ) as Queues;
}
