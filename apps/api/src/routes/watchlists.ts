import {
  analysisKeys,
  DEFAULT_POSITION_SIZE_USD,
  isSolanaAddress,
  USER_LIMITS,
} from '@degenguard/shared';
import {
  addWatchedTokenResponseSchema,
  addWatchedTokenSchema,
  analysisOutcomeSchema,
  watchlistNameSchema,
  watchlistSchema,
  watchlistsResponseSchema,
} from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { requireUser } from '../auth/session.js';
import { AppError } from '../errors.js';
import type { WatchStore } from '../watch/store.js';

export type WatchDeps = {
  store: WatchStore;
  /** Starts the same analysis the token page asks for. */
  enqueueAnalysis: (data: { mint: string; positionSizeUsd: string }) => Promise<unknown>;
  readRedis: (key: string) => Promise<string | null>;
  waitMs?: number;
  pollMs?: number;
};

const notFound = () => new AppError('ERR_NOT_FOUND', 'Resource not found.');
const limitReached = (what: string) =>
  new AppError('ERR_LIMIT_REACHED', `You have reached the limit of ${what}.`);

export const watchlistRoutes =
  (deps: WatchDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    const { store } = deps;

    /** The stored token, analyzing it first when this is the first time anyone looked (FR-WATCH-03). */
    async function tokenFor(mint: string) {
      const known = await store.tokenByMint(mint);
      if (known) return known;

      await deps.enqueueAnalysis({ mint, positionSizeUsd: DEFAULT_POSITION_SIZE_USD });
      const until = Date.now() + (deps.waitMs ?? 15_000);
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, deps.pollMs ?? 300));
        const found = await store.tokenByMint(mint);
        if (found) return found;
      }
      const stored = await deps.readRedis(
        analysisKeys.result(mint, String(Number(DEFAULT_POSITION_SIZE_USD))),
      );
      const outcome = analysisOutcomeSchema.safeParse(stored === null ? null : JSON.parse(stored));
      if (outcome.success && outcome.data.outcome === 'not_supported') {
        throw new AppError(
          'ERR_TOKEN_NOT_SUPPORTED',
          'We found no Solana trading pool for this token that we can analyze.',
        );
      }
      throw new AppError(
        'ERR_PROVIDER_UNAVAILABLE',
        'We could not analyze this token yet. Please try again shortly.',
      );
    }

    app.get(
      '/watchlists',
      { schema: { response: { 200: watchlistsResponseSchema } } },
      async (request) => {
        const { user } = requireUser(request);
        await store.ensureDefaultList(user.id);
        return { data: await store.lists(user.id) };
      },
    );

    app.post(
      '/watchlists',
      { schema: { body: watchlistNameSchema, response: { 201: watchlistSchema } } },
      async (request, reply) => {
        const { user } = requireUser(request);
        if ((await store.listCount(user.id)) >= USER_LIMITS.watchlists) {
          throw limitReached(`${String(USER_LIMITS.watchlists)} watchlists`);
        }
        return reply.code(201).send(await store.createList(user.id, request.body.name));
      },
    );

    const listParams = z.object({ id: z.uuid() });

    app.patch(
      '/watchlists/:id',
      {
        schema: {
          params: listParams,
          body: watchlistNameSchema,
          response: { 200: watchlistSchema },
        },
      },
      async (request) => {
        const { user } = requireUser(request);
        const renamed = await store.renameList(user.id, request.params.id, request.body.name);
        if (!renamed) throw notFound();
        return renamed;
      },
    );

    app.delete('/watchlists/:id', { schema: { params: listParams } }, async (request, reply) => {
      const { user } = requireUser(request);
      if (!(await store.deleteList(user.id, request.params.id))) throw notFound();
      await store.retireOrphanSafetyAlerts(user.id);
      return reply.code(204).send();
    });

    app.post(
      '/watchlists/:id/tokens',
      {
        schema: {
          params: listParams,
          body: addWatchedTokenSchema,
          response: { 200: addWatchedTokenResponseSchema, 201: addWatchedTokenResponseSchema },
        },
      },
      async (request, reply) => {
        const { user } = requireUser(request);
        const info = await store.listInfo(user.id, request.params.id);
        if (!info) throw notFound();
        const { mint, createDefaultAlert } = request.body;
        if (!isSolanaAddress(mint)) {
          throw new AppError('ERR_INVALID_MINT', 'That is not a valid Solana token address.');
        }
        if (info.tokenCount >= USER_LIMITS.tokensPerWatchlist) {
          throw limitReached(`${String(USER_LIMITS.tokensPerWatchlist)} tokens in a watchlist`);
        }

        const token = await tokenFor(mint);
        const { added, addedAt } = await store.addToken(request.params.id, token.id);

        // One default alert per token and user, however many lists hold the token.
        let defaultAlertId: string | null = null;
        if (createDefaultAlert) {
          defaultAlertId = await store.findSafetyAlert(user.id, token.id);
          if (defaultAlertId === null && (await store.alertCount(user.id)) < USER_LIMITS.alerts) {
            defaultAlertId = await store.createSafetyAlert(user.id, token.id, 'high');
          }
        }
        return reply
          .code(added ? 201 : 200)
          .send({ watchlistToken: { mint, addedAt: addedAt.toISOString() }, defaultAlertId });
      },
    );

    app.delete(
      '/watchlists/:id/tokens/:mint',
      { schema: { params: z.object({ id: z.uuid(), mint: z.string() }) } },
      async (request, reply) => {
        const { user } = requireUser(request);
        if (!(await store.removeToken(user.id, request.params.id, request.params.mint))) {
          throw notFound();
        }
        await store.retireOrphanSafetyAlerts(user.id);
        return reply.code(204).send();
      },
    );

    done();
  };
