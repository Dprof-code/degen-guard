import {
  GOVERNOR_MODE_KEY,
  GovernorMode,
  HEARTBEAT_KEY,
  heartbeatAgeSeconds,
} from '@degenguard/shared';
import {
  healthResponseSchema,
  systemStatusResponseSchema,
  type SystemStatusResponse,
} from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

export type SystemDeps = {
  dataMode: SystemStatusResponse['dataMode'];
  pingDb: () => Promise<unknown>;
  pingRedis: () => Promise<unknown>;
  readRedis: (key: string) => Promise<string | null>;
  readTierIntervals: () => Promise<SystemStatusResponse['tierIntervals']>;
  now: () => Date;
};

const CHECK_TIMEOUT_MS = 2_000;

/** False when the dependency throws or does not answer in time. */
async function responds(check: () => Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error('timeout'));
    }, CHECK_TIMEOUT_MS);
  });
  try {
    await Promise.race([check(), timeout]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export const systemRoutes =
  (deps: SystemDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    app.get(
      '/health',
      { schema: { response: { 200: healthResponseSchema, 503: healthResponseSchema } } },
      async (_request, reply) => {
        const [db, redis] = await Promise.all([responds(deps.pingDb), responds(deps.pingRedis)]);
        const beat = redis ? await deps.readRedis(HEARTBEAT_KEY).catch(() => null) : null;
        // The worker has its own health check, so `ok` covers the API's dependencies.
        const ok = db && redis;

        return reply.code(ok ? 200 : 503).send({
          ok,
          db,
          redis,
          workerHeartbeatAgeS: heartbeatAgeSeconds(beat, deps.now()),
        });
      },
    );

    app.get(
      '/system/status',
      { schema: { response: { 200: systemStatusResponseSchema } } },
      async () => {
        const [storedMode, tierIntervals] = await Promise.all([
          deps.readRedis(GOVERNOR_MODE_KEY),
          deps.readTierIntervals(),
        ]);
        // No stored mode means the governor has not restricted anything.
        const governorMode = z.enum(GovernorMode).catch('normal').parse(storedMode);

        return {
          dataMode: deps.dataMode,
          governorMode,
          degraded: governorMode !== 'normal',
          tierIntervals,
        };
      },
    );

    done();
  };
