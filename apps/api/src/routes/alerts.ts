import { AlertType, isSolanaAddress, USER_LIMITS } from '@degenguard/shared';
import {
  alertEventSchema,
  alertSchema,
  createAlertSchema,
  eventsQuerySchema,
  notificationSchema,
  parseAlertParams,
  patchAlertSchema,
  readNotificationsSchema,
} from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AlertStore } from '../alerts/store.js';
import { requireUser } from '../auth/session.js';
import { AppError } from '../errors.js';

export type AlertDeps = { store: AlertStore; now?: () => Date };

const notFound = () => new AppError('ERR_NOT_FOUND', 'Resource not found.');

/** The parameters of the alert type, or a 422 that names what is wrong. */
function checkedParams(type: AlertType, params: unknown): unknown {
  const parsed = parseAlertParams(type, params);
  if (parsed.success) return parsed.data;
  throw new AppError('ERR_VALIDATION', 'The alert settings are not valid.', {
    issues: parsed.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  });
}

export const alertRoutes =
  (deps: AlertDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    const { store } = deps;
    const now = deps.now ?? (() => new Date());
    const idParams = z.object({ id: z.uuid() });

    app.post(
      '/alerts',
      { schema: { body: createAlertSchema, response: { 201: z.object({ alert: alertSchema }) } } },
      async (request, reply) => {
        const { user } = requireUser(request);
        const body = request.body;
        if (!isSolanaAddress(body.mint)) {
          throw new AppError('ERR_INVALID_MINT', 'That is not a valid Solana token address.');
        }
        const params = checkedParams(body.type, body.params);
        if ((await store.alertCount(user.id)) >= USER_LIMITS.alerts) {
          throw new AppError(
            'ERR_LIMIT_REACHED',
            `You have reached the limit of ${String(USER_LIMITS.alerts)} alerts.`,
          );
        }
        const token = await store.tokenByMint(body.mint);
        if (!token) {
          throw new AppError(
            'ERR_NOT_FOUND',
            'DegenGuard has not analyzed this token yet. Open its page first.',
          );
        }
        if (body.positionId !== undefined) {
          if (body.type !== 'TARGET_HIT' && body.type !== 'STOP_HIT') {
            throw new AppError(
              'ERR_VALIDATION',
              'Only target and stop alerts can be linked to a position.',
            );
          }
          if (!(await store.ownsPosition(user.id, body.positionId, token.id))) throw notFound();
        }
        const alert = await store.create(user.id, token.id, {
          positionId: body.positionId,
          type: body.type,
          params,
          mode: body.mode,
          cooldownMinutes: body.cooldownMinutes,
          channels: body.channels,
          minSeverityForTelegram: body.minSeverityForTelegram,
        });
        return reply.code(201).send({ alert });
      },
    );

    app.get(
      '/alerts',
      {
        schema: {
          querystring: z.object({
            mint: z.string().optional(),
            status: z.enum(['ACTIVE', 'PAUSED', 'FIRED']).optional(),
          }),
          response: { 200: z.object({ data: z.array(alertSchema) }) },
        },
      },
      async (request) => {
        const { user } = requireUser(request);
        const { mint, status } = request.query;
        return {
          data: await store.list(user.id, {
            ...(mint ? { mint } : {}),
            ...(status ? { status } : {}),
          }),
        };
      },
    );

    // Registered before /alerts/:id so "events" is not read as an id.
    app.get(
      '/alerts/events',
      {
        schema: {
          querystring: eventsQuerySchema,
          response: {
            200: z.object({ data: z.array(alertEventSchema), nextCursor: z.string().nullable() }),
          },
        },
      },
      async (request) => {
        const { user } = requireUser(request);
        const { state, severity, cursor, limit } = request.query;
        return store.events(user.id, {
          limit,
          ...(state ? { state } : {}),
          ...(severity ? { severity } : {}),
          ...(cursor ? { cursor } : {}),
        });
      },
    );

    app.get(
      '/alerts/events/:id',
      { schema: { params: idParams, response: { 200: z.object({ event: alertEventSchema }) } } },
      async (request) => {
        const { user } = requireUser(request);
        const event = await store.event(user.id, request.params.id);
        if (!event) throw notFound();
        return { event };
      },
    );

    app.post(
      '/alerts/events/:id/ack',
      { schema: { params: idParams, response: { 200: z.object({ event: alertEventSchema }) } } },
      async (request) => {
        const { user } = requireUser(request);
        const event = await store.acknowledge(user.id, request.params.id);
        if (!event) throw notFound();
        return { event };
      },
    );

    app.get(
      '/alerts/:id',
      { schema: { params: idParams, response: { 200: z.object({ alert: alertSchema }) } } },
      async (request) => {
        const { user } = requireUser(request);
        const alert = await store.get(user.id, request.params.id);
        if (!alert) throw notFound();
        return { alert };
      },
    );

    app.patch(
      '/alerts/:id',
      {
        schema: {
          params: idParams,
          body: patchAlertSchema,
          response: { 200: z.object({ alert: alertSchema }) },
        },
      },
      async (request) => {
        const { user } = requireUser(request);
        const current = await store.get(user.id, request.params.id);
        if (!current) throw notFound();
        const body = request.body;
        // New settings, or resuming an alert that had finished, start it fresh (TDD §6.8).
        const changesParams = body.params !== undefined;
        const resumes = body.status === 'ACTIVE' && current.status !== 'ACTIVE';
        const params = changesParams ? checkedParams(current.type, body.params) : undefined;
        const updated = await store.update(
          user.id,
          current.id,
          {
            ...(params === undefined ? {} : { params }),
            ...(body.status ? { status: body.status } : {}),
            ...(body.mode ? { mode: body.mode } : {}),
            ...(body.cooldownMinutes === undefined
              ? {}
              : { cooldownMinutes: body.cooldownMinutes }),
            ...(body.channels ? { channels: body.channels } : {}),
            ...(body.minSeverityForTelegram
              ? { minSeverityForTelegram: body.minSeverityForTelegram }
              : {}),
          },
          changesParams || resumes,
        );
        if (!updated) throw notFound();
        return { alert: updated };
      },
    );

    app.delete('/alerts/:id', { schema: { params: idParams } }, async (request, reply) => {
      const { user } = requireUser(request);
      if (!(await store.remove(user.id, request.params.id))) throw notFound();
      return reply.code(204).send();
    });

    app.get(
      '/notifications',
      {
        schema: {
          querystring: z.object({ since: z.iso.datetime().optional() }),
          response: {
            200: z.object({
              data: z.array(notificationSchema),
              unread: z.number().int(),
              serverTime: z.string(),
            }),
          },
        },
      },
      async (request) => {
        const { user } = requireUser(request);
        const { since } = request.query;
        const result = await store.notifications(user.id, since ? new Date(since) : null);
        return { ...result, serverTime: now().toISOString() };
      },
    );

    app.post(
      '/notifications/read',
      {
        schema: {
          body: readNotificationsSchema,
          response: { 200: z.object({ updated: z.number().int() }) },
        },
      },
      async (request) => {
        const { user } = requireUser(request);
        return { updated: await store.markRead(user.id, request.body) };
      },
    );

    done();
  };
