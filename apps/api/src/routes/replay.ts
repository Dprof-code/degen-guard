import { replayRunSchema, scenarioInfoSchema, startReplayBodySchema } from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { requireAdmin } from '../auth/session.js';
import { AppError } from '../errors.js';
import type { ReplayStore } from '../replay/store.js';

/** `dataMode` is the mode the whole stack runs in; a live worker cannot play a replay (D-234). */
export type ReplayDeps = { store: ReplayStore; dataMode?: 'live' | 'replay' };

const notFound = () => new AppError('ERR_NOT_FOUND', 'Resource not found.');

/** Replay console routes (TDD §6, FR-ADMIN-03, FR-ADMIN-06). Admins only. */
export const replayRoutes =
  ({ store, dataMode }: ReplayDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    app.get(
      '/admin/replay/scenarios',
      { schema: { response: { 200: z.object({ scenarios: z.array(scenarioInfoSchema) }) } } },
      async (request) => {
        requireAdmin(request);
        return { scenarios: await store.scenarios() };
      },
    );

    app.get(
      '/admin/replay/runs',
      { schema: { response: { 200: z.object({ runs: z.array(replayRunSchema) }) } } },
      async (request) => {
        requireAdmin(request);
        return { runs: await store.runs() };
      },
    );

    app.post(
      '/admin/replay/:scenario/start',
      {
        schema: {
          params: z.object({ scenario: z.string().regex(/^[a-z0-9][a-z0-9-]*$/) }),
          body: startReplayBodySchema,
          response: { 201: z.object({ runId: z.uuid() }) },
        },
      },
      async (request, reply) => {
        const { user } = requireAdmin(request);
        if (dataMode === 'live') {
          throw new AppError(
            'ERR_CONFLICT',
            'Replay is off while the server shows live data. Set DATA_MODE=replay, restart, and try again.',
          );
        }
        const scenario = (await store.scenarios()).find((s) => s.name === request.params.scenario);
        if (!scenario) throw notFound();

        const targetUserId = request.body.targetUserId ?? user.id;
        if (!(await store.userExists(targetUserId))) throw notFound();
        if (await store.active()) {
          throw new AppError('ERR_CONFLICT', 'A replay is already running. Stop it first.');
        }

        const run = await store.create({
          scenario: scenario.name,
          speed: request.body.speed ?? scenario.speed,
          simulated: scenario.steps > 0,
          targetUserId,
          startedById: user.id,
        });
        await store.audit({ actorId: user.id, action: 'replay.start', runId: run.id });
        await store.enqueueStart(run.id);
        return reply.code(201).send({ runId: run.id });
      },
    );

    app.post(
      '/admin/replay/:runId/stop',
      {
        schema: {
          params: z.object({ runId: z.uuid() }),
          response: { 200: z.object({ runId: z.uuid() }) },
        },
      },
      async (request) => {
        const { user } = requireAdmin(request);
        const run = await store.run(request.params.runId);
        if (!run) throw notFound();
        await store.audit({ actorId: user.id, action: 'replay.stop', runId: run.id });
        await store.enqueueStop(run.id);
        return { runId: run.id };
      },
    );

    app.delete(
      '/admin/replay/:runId/data',
      {
        schema: {
          params: z.object({ runId: z.uuid() }),
          response: { 200: z.object({ purged: z.number().int() }) },
        },
      },
      async (request) => {
        const { user } = requireAdmin(request);
        const result = await store.purge(request.params.runId);
        if (!result.ok) {
          if (result.reason === 'not_found') throw notFound();
          if (result.reason === 'still_running') {
            throw new AppError('ERR_CONFLICT', 'Stop the replay before removing its data.');
          }
          // Nothing was made, or it was already removed: not an error.
          return { purged: 0 };
        }
        await store.audit({
          actorId: user.id,
          action: 'replay.purge',
          runId: request.params.runId,
        });
        return { purged: result.tokens };
      },
    );

    done();
  };
