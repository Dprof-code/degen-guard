import { HEARTBEAT_KEY } from '@degenguard/shared';
import { loadEnv } from '@degenguard/shared/env';
import { Redis } from 'ioredis';

import { isHeartbeatFresh } from './health.js';

// Run by the container health check; the exit code is the result.
const redis = new Redis(loadEnv().REDIS_URL, {
  lazyConnect: true,
  connectTimeout: 5_000,
  maxRetriesPerRequest: 0,
  retryStrategy: () => null,
});
// The failed command below reports the problem.
redis.on('error', () => undefined);

try {
  await redis.connect();
  const stored = await redis.get(HEARTBEAT_KEY);
  process.exitCode = isHeartbeatFresh(stored, new Date()) ? 0 : 1;
} catch {
  process.exitCode = 1;
} finally {
  redis.disconnect();
}
