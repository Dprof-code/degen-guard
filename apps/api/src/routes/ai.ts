import {
  ask,
  alertEventPack,
  AiQuotaError,
  AiUnavailableError,
  evidenceHash,
  explain,
  tokenPack,
  type BudgetStore,
  type ClaudeClient,
  type Limits,
} from '@degenguard/ai';
import { isSolanaAddress, PROMPT_VERSION } from '@degenguard/shared';
import {
  askRequestSchema,
  askResponseSchema,
  explainRequestSchema,
  explainResponseSchema,
} from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import type { InsightStore } from '../ai/store.js';
import { requireUser } from '../auth/session.js';
import { AppError } from '../errors.js';

export type AiDeps = {
  store: InsightStore;
  /** Null when no Anthropic key is set. */
  client: ClaudeClient | null;
  budget: BudgetStore;
  /** Read on every request, so the admin switch takes effect at once. */
  readLimits: () => Promise<Limits>;
  now?: () => Date;
};

/** A template answer is asked for again after this long, in case the model works by then. */
const FALLBACK_RETRY_MS = 15 * 60_000;

const notFound = () => new AppError('ERR_NOT_FOUND', 'Resource not found.');
const unavailable = () =>
  new AppError('ERR_AI_UNAVAILABLE', 'Explanations are unavailable right now.');

export const aiRoutes =
  (deps: AiDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    const now = deps.now ?? (() => new Date());

    app.post(
      '/ai/explain',
      { schema: { body: explainRequestSchema, response: { 200: explainResponseSchema } } },
      async (request) => {
        const { subject, id, scoreKind } = request.body;
        const auth = request.auth;
        // Guests may ask about a token; events and score changes belong to a signed-in user.
        if (subject !== 'token' && !auth) {
          throw new AppError('ERR_UNAUTHENTICATED', 'Please sign in to continue.');
        }
        const limits = await deps.readLimits();
        if (!limits.enabled || deps.client === null) throw unavailable();

        let pack;
        let subjectType: 'token' | 'alert_event';
        let subjectId: string;
        let isSimulated: boolean;
        if (subject === 'alert_event') {
          const source = await deps.store.alertEventSource(auth?.user.id ?? '', id);
          if (!source) throw notFound();
          pack = alertEventPack(source.input);
          subjectType = 'alert_event';
          subjectId = source.eventId;
          isSimulated = source.isSimulated;
        } else {
          if (!isSolanaAddress(id)) {
            throw new AppError('ERR_INVALID_MINT', 'That is not a valid Solana token address.');
          }
          if (subject === 'score_change' && !scoreKind) {
            throw new AppError('ERR_VALIDATION', 'Say which score changed.');
          }
          const source = await deps.store.tokenSource(
            id,
            subject === 'score_change' ? scoreKind : undefined,
          );
          if (!source) throw notFound();
          pack = tokenPack(source.input);
          subjectType = 'token';
          subjectId = subject === 'score_change' ? `${id}#${scoreKind ?? ''}` : id;
          isSimulated = source.isSimulated;
        }

        // Unchanged evidence reuses the stored answer and costs nothing (FR-AI-02).
        const hash = evidenceHash(pack);
        const stored = await deps.store.find({
          subjectType,
          subjectId,
          evidenceHash: hash,
          promptVersion: PROMPT_VERSION.explain,
        });
        const fresh =
          stored !== null &&
          (stored.origin === 'model' ||
            now().getTime() - stored.createdAt.getTime() < FALLBACK_RETRY_MS);
        if (stored && fresh) {
          return {
            insight: {
              ...stored.body,
              model: stored.model,
              promptVersion: stored.promptVersion,
              createdAt: stored.createdAt.toISOString(),
            },
            cached: true,
          };
        }

        let result;
        try {
          result = await explain(
            { client: deps.client, budget: deps.budget, limits, now },
            pack,
            auth ? { kind: 'user', id: auth.user.id } : { kind: 'guest', id: request.ip },
          );
        } catch (error) {
          if (error instanceof AiQuotaError) {
            throw new AppError('ERR_AI_QUOTA', 'You have used the explanations available for now.');
          }
          if (error instanceof AiUnavailableError) throw unavailable();
          throw error;
        }
        await deps.store.save({
          subjectType,
          subjectId,
          model: result.model,
          promptVersion: result.promptVersion,
          evidenceHash: result.evidenceHash,
          origin: result.origin,
          body: result.body,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          isSimulated,
        });
        return {
          insight: {
            ...result.body,
            model: result.model,
            promptVersion: result.promptVersion,
            createdAt: now().toISOString(),
          },
          cached: false,
        };
      },
    );

    app.post(
      '/ai/ask',
      { schema: { body: askRequestSchema, response: { 200: askResponseSchema } } },
      async (request) => {
        const auth = requireUser(request);
        const { mint, question } = request.body;
        if (!isSolanaAddress(mint)) {
          throw new AppError('ERR_INVALID_MINT', 'That is not a valid Solana token address.');
        }
        const limits = await deps.readLimits();
        if (!limits.enabled || deps.client === null) throw unavailable();
        const source = await deps.store.tokenSource(mint);
        if (!source) throw notFound();

        let result;
        try {
          result = await ask(
            { client: deps.client, budget: deps.budget, limits, now },
            tokenPack(source.input),
            question,
            { kind: 'user', id: auth.user.id },
          );
        } catch (error) {
          if (error instanceof AiQuotaError) {
            throw new AppError('ERR_AI_QUOTA', 'You have used the explanations available for now.');
          }
          if (error instanceof AiUnavailableError) throw unavailable();
          throw error;
        }
        // Kept for audit: model, prompt version and evidence hash go with every output (PRD §11.3).
        await deps.store.save({
          subjectType: 'token',
          subjectId: `${mint}#ask`,
          model: result.model,
          promptVersion: result.promptVersion,
          evidenceHash: result.evidenceHash,
          origin: result.origin === 'model' ? 'model' : 'fallback',
          body: result.body,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          isSimulated: source.isSimulated,
        });
        return { ...result.body, model: result.model };
      },
    );

    done();
  };
