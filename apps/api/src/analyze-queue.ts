import { ANALYZE_JOB } from '@degenguard/shared';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';

export function createAnalyzeQueue(connection: Redis) {
  const queue = new Queue('token-analysis', { connection });
  return {
    queue,
    enqueue: (data: { mint: string; positionSizeUsd: string }) =>
      queue.add(ANALYZE_JOB, data, {
        // The same request while one is running joins it. BullMQ ids cannot contain ":".
        jobId: `${ANALYZE_JOB}-${data.mint}-${data.positionSizeUsd}`,
        // MONITORING §6: user-initiated work goes first, with two attempts.
        priority: 1,
        attempts: 2,
        removeOnComplete: true,
        removeOnFail: true,
      }),
  };
}
