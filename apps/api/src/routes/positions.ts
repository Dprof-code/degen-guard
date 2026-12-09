import { isSolanaAddress, USER_LIMITS } from '@degenguard/shared';
import {
  createPositionSchema,
  patchPositionSchema,
  positionDetailSchema,
  positionsResponseSchema,
} from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { requireUser } from '../auth/session.js';
import { AppError } from '../errors.js';
import type { PositionStore } from '../positions/store.js';
import { tokenFor, type TokenLookup } from './token-for.js';

export type PositionDeps = Omit<TokenLookup, 'tokenByMint'> & {
  store: PositionStore;
  /** Asks for an analysis made for the position's own size, so exitability uses it (FR-WATCH-05). */
  analyzeAtSize: (mint: string, sizeUsd: string) => Promise<unknown>;
};

const idParams = z.object({ id: z.uuid() });
const notFound = () => new AppError('ERR_NOT_FOUND', 'Resource not found.');

export const positionRoutes =
  (deps: PositionDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    const { store } = deps;

    /** Best effort: a failed queue call must not undo the saved position. */
    async function analyze(position: { mint: string; exitSizeUsd: string | null }) {
      if (position.exitSizeUsd === null) return;
      try {
        await deps.analyzeAtSize(position.mint, position.exitSizeUsd);
      } catch {
        // The next monitoring pass still quotes the token; only the size-specific score waits.
      }
    }

    app.get(
      '/positions',
      { schema: { response: { 200: positionsResponseSchema } } },
      async (request) => {
        const { user } = requireUser(request);
        return { data: await store.list(user.id) };
      },
    );

    app.post(
      '/positions',
      { schema: { body: createPositionSchema, response: { 201: positionDetailSchema } } },
      async (request, reply) => {
        const { user } = requireUser(request);
        const body = request.body;
        if (!isSolanaAddress(body.mint)) {
          throw new AppError('ERR_INVALID_MINT', 'That is not a valid Solana token address.');
        }
        if ((await store.count(user.id)) >= USER_LIMITS.positions) {
          throw new AppError(
            'ERR_LIMIT_REACHED',
            `You have reached the limit of ${String(USER_LIMITS.positions)} positions.`,
          );
        }
        const token = await tokenFor({ ...deps, tokenByMint: store.tokenByMint }, body.mint);
        const position = await store.create(user.id, token.id, body);
        await analyze(position);
        return reply.code(201).send(position);
      },
    );

    app.get(
      '/positions/:id',
      { schema: { params: idParams, response: { 200: positionDetailSchema } } },
      async (request) => {
        const { user } = requireUser(request);
        const position = await store.get(user.id, request.params.id);
        if (!position) throw notFound();
        return position;
      },
    );

    app.patch(
      '/positions/:id',
      {
        schema: {
          params: idParams,
          body: patchPositionSchema,
          response: { 200: positionDetailSchema },
        },
      },
      async (request) => {
        const { user } = requireUser(request);
        const position = await store.update(user.id, request.params.id, request.body);
        if (!position) throw notFound();
        await analyze(position);
        return position;
      },
    );

    app.delete('/positions/:id', { schema: { params: idParams } }, async (request, reply) => {
      const { user } = requireUser(request);
      if (!(await store.close(user.id, request.params.id))) throw notFound();
      return reply.code(204).send();
    });

    done();
  };
