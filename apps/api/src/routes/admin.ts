import { GOVERNOR_MODE_KEY, GovernorMode } from '@degenguard/shared';
import {
  adminStatusResponseSchema,
  deadLettersResponseSchema,
  patchSettingSchema,
  settingSchema,
  settingsResponseSchema,
  type Setting,
} from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AdminStore, DeadLetters } from '../admin/store.js';
import { requireAdmin } from '../auth/session.js';
import { AppError } from '../errors.js';

export type AdminDeps = {
  store: AdminStore;
  deadLetters: DeadLetters;
  dataMode: 'live' | 'replay';
  readRedis: (key: string) => Promise<string | null>;
  /** CoinGecko credits used so far today, from the live counters. */
  creditsToday: (now: Date) => Promise<number>;
  now: () => Date;
};

const HOUR_MS = 3_600_000;
const notFound = () => new AppError('ERR_NOT_FOUND', 'Resource not found.');

const present = (row: Awaited<ReturnType<AdminStore['settings']>>[number]): Setting => ({
  ...row,
  valueType: row.valueType as Setting['valueType'],
  updatedAt: row.updatedAt.toISOString(),
});

/** Operator status, settings and dead letters (TDD §6, FR-ADMIN-01, 02, 05, FR-CFG-01…03). */
export const adminRoutes =
  (deps: AdminDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    const { store } = deps;

    app.get(
      '/admin/status',
      { schema: { response: { 200: adminStatusResponseSchema } } },
      async (request) => {
        requireAdmin(request);
        const now = deps.now();
        const [settings, usage, depths, last, h1, h24, mode, credits] = await Promise.all([
          store.settings(),
          store.usageToday(now),
          deps.deadLetters.depths(),
          store.lastRefresh(),
          store.latency(now, HOUR_MS),
          store.latency(now, 24 * HOUR_MS),
          deps.readRedis(GOVERNOR_MODE_KEY),
          deps.creditsToday(now),
        ]);
        const iso = (d: Date | null) => (d === null ? null : d.toISOString());
        return {
          generatedAt: now.toISOString(),
          dataMode: deps.dataMode,
          governorMode: GovernorMode.find((m) => m === mode) ?? 'normal',
          credits: {
            usedToday: credits,
            dailyBudget: Number(
              settings.find((s) => s.key === 'cg.daily_credit_budget')?.value ?? 0,
            ),
          },
          providers: usage.map(({ provider, calls, errors, rateLimited }) => ({
            provider,
            calls,
            errors,
            rateLimited,
          })),
          queues: depths,
          lastRefresh: { t1: iso(last[1]), t2: iso(last[2]), t3: iso(last[3]) },
          latency: { h1, h24 },
          deadLetterCount: depths.reduce((sum, q) => sum + q.failed, 0),
        };
      },
    );

    app.get(
      '/admin/settings',
      { schema: { response: { 200: settingsResponseSchema } } },
      async (request) => {
        requireAdmin(request);
        return { settings: (await store.settings()).map(present) };
      },
    );

    app.patch(
      '/admin/settings/:key',
      {
        schema: {
          params: z.object({ key: z.string().max(80) }),
          body: patchSettingSchema,
          response: { 200: settingSchema },
        },
      },
      async (request) => {
        const { user } = requireAdmin(request);
        const result = await store.updateSetting({
          key: request.params.key,
          value: request.body.value,
          reason: request.body.reason,
          actorId: user.id,
        });
        if (!result.ok && result.reason === 'unknown_key') throw notFound();
        if (!result.ok) {
          throw new AppError('ERR_VALIDATION', 'The request is not valid.', {
            fields: [{ field: 'value', message: result.message }],
          });
        }
        return present(result.row);
      },
    );

    app.get(
      '/admin/dead-letters',
      { schema: { response: { 200: deadLettersResponseSchema } } },
      async (request) => {
        requireAdmin(request);
        return { deadLetters: await deps.deadLetters.list() };
      },
    );

    const deadLetterAction = (action: 'retry' | 'discard') => {
      app.post(
        `/admin/dead-letters/:id/${action}`,
        {
          schema: {
            params: z.object({ id: z.string().max(200) }),
            response: { 200: z.object({ ok: z.literal(true) }) },
          },
        },
        async (request) => {
          const { user } = requireAdmin(request);
          if (!(await deps.deadLetters[action](request.params.id))) throw notFound();
          await store.audit({
            actorId: user.id,
            action: `dead_letter.${action}`,
            targetType: 'job',
            targetId: request.params.id,
            payload: {},
          });
          return { ok: true as const };
        },
      );
    };
    deadLetterAction('retry');
    deadLetterAction('discard');

    done();
  };
