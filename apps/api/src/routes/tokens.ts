import { analysisKeys, DEFAULT_POSITION_SIZE_USD, isSolanaAddress } from '@degenguard/shared';
import {
  analysisOutcomeSchema,
  analysisPendingSchema,
  analysisResponseSchema,
  analyzeRequestSchema,
  exitabilityQuerySchema,
  exitabilityResponseSchema,
  thesisSchema,
  type AnalysisOutcome,
} from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { AppError } from '../errors.js';

export type TokenDeps = {
  readRedis: (key: string) => Promise<string | null>;
  markPending: (key: string) => Promise<unknown>;
  /** Adds the `analyze-token` job; a job already queued for the same request is reused. */
  enqueue: (data: { mint: string; positionSizeUsd: string }) => Promise<unknown>;
  guestLimit: () => Promise<number>;
  /** TDD §6.5: the request waits at most this long before answering PENDING. */
  waitMs?: number;
  pollMs?: number;
};

const checkMint = (mint: string) => {
  if (isSolanaAddress(mint)) return mint;
  throw new AppError('ERR_INVALID_MINT', 'That is not a valid Solana token address.', {
    field: 'mint',
  });
};

const pending = (mint: string) => ({
  status: 'PENDING' as const,
  pollUrl: `/api/v1/tokens/${mint}`,
});

function parseOutcome(stored: string | null): AnalysisOutcome | null {
  if (stored === null) return null;
  try {
    // A result written by an older version is simply analyzed again.
    return analysisOutcomeSchema.safeParse(JSON.parse(stored)).data ?? null;
  } catch {
    return null;
  }
}

function analysisOf(result: AnalysisOutcome) {
  switch (result.outcome) {
    case 'ok':
      return result.analysis;
    case 'not_supported':
      throw new AppError(
        'ERR_TOKEN_NOT_SUPPORTED',
        'We found no Solana trading pool for this token that we can analyze.',
      );
    case 'budget_exhausted':
      throw new AppError(
        'ERR_DATA_BUDGET_EXHAUSTED',
        "Today's data allowance is used up. Please try again tomorrow.",
      );
    case 'unavailable':
      throw new AppError(
        'ERR_PROVIDER_UNAVAILABLE',
        'Market data is unavailable right now. Please try again shortly.',
      );
  }
}

export const tokenRoutes =
  (deps: TokenDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    const read = async (key: string) => parseOutcome(await deps.readRedis(key));

    async function waitFor(key: string) {
      const until = Date.now() + (deps.waitMs ?? 12_000);
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, deps.pollMs ?? 200));
        const result = await read(key);
        if (result) return result;
      }
      return null;
    }

    /** The cached result for this size, or the one the worker produces while we wait. */
    async function analyze(mint: string, size: string | undefined) {
      // One spelling per amount, so "500" and "500.00" share a result.
      const positionSizeUsd = String(Number(size ?? DEFAULT_POSITION_SIZE_USD));
      const key = analysisKeys.result(mint, positionSizeUsd);
      const cached = await read(key);
      if (cached) return cached;
      await deps.markPending(analysisKeys.pending(mint));
      await deps.enqueue({ mint, positionSizeUsd });
      return waitFor(key);
    }

    // Both can start provider calls, so both count against the guest limit.
    const rateLimit = { max: () => deps.guestLimit(), timeWindow: '10 minutes' };

    app.post(
      '/tokens/analyze',
      {
        config: { rateLimit },
        schema: {
          body: analyzeRequestSchema,
          response: { 200: analysisResponseSchema, 202: analysisPendingSchema },
        },
      },
      async (request, reply) => {
        const mint = checkMint(request.body.mint.trim());
        const result = await analyze(mint, request.body.positionSizeUsd);
        if (!result) return reply.code(202).send(pending(mint));
        return analysisOf(result);
      },
    );

    app.get(
      '/tokens/:mint/exitability',
      {
        config: { rateLimit },
        schema: {
          params: z.object({ mint: z.string() }),
          querystring: exitabilityQuerySchema,
          response: { 200: exitabilityResponseSchema, 202: analysisPendingSchema },
        },
      },
      async (request, reply) => {
        const mint = checkMint(request.params.mint);
        const { sizeUsd } = request.query;
        const result = await analyze(mint, sizeUsd);
        if (!result) {
          const query = sizeUsd === undefined ? '' : `?sizeUsd=${sizeUsd}`;
          return reply
            .code(202)
            .send({ status: 'PENDING', pollUrl: `/api/v1/tokens/${mint}/exitability${query}` });
        }
        const { scores, exit } = analysisOf(result);
        return { exitability: scores.exitability, exit };
      },
    );

    app.get(
      '/tokens/:mint',
      {
        schema: {
          params: z.object({ mint: z.string() }),
          response: { 200: analysisResponseSchema, 202: analysisPendingSchema },
        },
      },
      async (request, reply) => {
        const mint = checkMint(request.params.mint);
        const latest = await read(analysisKeys.latest(mint));
        if (latest) return analysisOf(latest);
        if (await deps.readRedis(analysisKeys.pending(mint))) {
          return reply.code(202).send(pending(mint));
        }
        throw new AppError('ERR_NOT_FOUND', 'This token has not been analyzed yet.');
      },
    );

    app.get(
      '/tokens/:mint/thesis',
      {
        schema: {
          params: z.object({ mint: z.string() }),
          response: { 200: thesisSchema, 202: analysisPendingSchema },
        },
      },
      async (request, reply) => {
        const mint = checkMint(request.params.mint);
        const latest = await read(analysisKeys.latest(mint));
        if (latest) return analysisOf(latest).thesis;
        if (await deps.readRedis(analysisKeys.pending(mint))) {
          return reply.code(202).send(pending(mint));
        }
        throw new AppError('ERR_NOT_FOUND', 'This token has not been analyzed yet.');
      },
    );

    done();
  };
