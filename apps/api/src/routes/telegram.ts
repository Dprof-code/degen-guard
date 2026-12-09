import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { hashLinkToken } from '@degenguard/database';
import {
  LINK_TOKEN_TTL_S,
  TELEGRAM_LINK_KEY_PREFIX,
  TELEGRAM_SECRET_HEADER,
} from '@degenguard/shared';
import { telegramLinkResponseSchema, telegramUpdateSchema } from '@degenguard/validation';
import type { FastifyPluginCallback } from 'fastify';

import { AppError } from '../errors.js';
import type { KeyValue } from '../auth/kv.js';
import { requireUser } from '../auth/session.js';

export type TelegramLinkView = { status: string; username: string | null };

export type TelegramStore = {
  read: (userId: string) => Promise<TelegramLinkView | null>;
  /** True when a connection was removed. */
  unlink: (userId: string) => Promise<boolean>;
};

export type TelegramDeps = {
  kv: KeyValue;
  store: TelegramStore;
  /** Without it the link route answers 503, since there is no bot to open. */
  botUsername?: string;
  now: () => Date;
  /** Replaceable so tests can know the token. */
  newToken?: () => string;
};

/** Account routes: they sit inside the signed-in, Origin-checked scope. */
export const telegramLinkRoutes =
  (deps: TelegramDeps): FastifyPluginCallback =>
  (app, _options, done) => {
    app.post(
      '/telegram/link',
      { schema: { response: { 200: telegramLinkResponseSchema } } },
      async (request) => {
        const auth = requireUser(request);
        if (deps.botUsername === undefined) {
          throw new AppError('ERR_PROVIDER_UNAVAILABLE', 'Telegram is not set up here.');
        }
        const token = (deps.newToken ?? (() => randomBytes(32).toString('base64url')))();
        await deps.kv.set(
          `${TELEGRAM_LINK_KEY_PREFIX}${hashLinkToken(token)}`,
          auth.user.id,
          LINK_TOKEN_TTL_S,
        );
        return {
          deepLink: `https://t.me/${deps.botUsername}?start=${token}`,
          expiresAt: new Date(deps.now().getTime() + LINK_TOKEN_TTL_S * 1000).toISOString(),
        };
      },
    );

    app.delete('/telegram/link', async (request, reply) => {
      const auth = requireUser(request);
      await deps.store.unlink(auth.user.id);
      return reply.code(204).send();
    });
    done();
  };

export type WebhookDeps = {
  /** The value Telegram sends in the secret header. */
  secret: string;
  /** The random part of the webhook address. */
  pathSecret: string;
  /** Hands an update to the worker. Must not do the work itself. */
  enqueue: (update: unknown) => Promise<unknown>;
};

const same = (a: string, b: string) => {
  // Hashed first so the two buffers have the same length.
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right);
};

/**
 * Where Telegram delivers updates (webhook mode). Not behind the Origin check or a session:
 * Telegram is identified by the two secrets. We answer quickly and leave the work to the worker.
 */
export const telegramWebhookRoutes =
  (deps: WebhookDeps): FastifyPluginCallback =>
  (app, _options, done) => {
    app.post<{ Params: { pathSecret: string } }>(
      '/telegram/webhook/:pathSecret',
      async (request, reply) => {
        const header = request.headers[TELEGRAM_SECRET_HEADER];
        const sent = typeof header === 'string' ? header : '';
        // Both are checked every time so the answer does not show which one was wrong.
        const pathOk = same(request.params.pathSecret, deps.pathSecret);
        const headerOk = same(sent, deps.secret);
        if (!pathOk || !headerOk) {
          throw new AppError('ERR_UNAUTHENTICATED', 'Not allowed.');
        }
        const update = telegramUpdateSchema.safeParse(request.body);
        // A valid caller sending something we do not use still gets a 200, so Telegram does not retry.
        if (update.success) await deps.enqueue(update.data);
        return reply.code(200).send({ ok: true });
      },
    );
    done();
  };
