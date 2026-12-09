import {
  emailStartResponseSchema,
  emailStartSchema,
  emailVerifySchema,
  meResponseSchema,
  settingsPatchSchema,
  signInResponseSchema,
  telegramVerifySchema,
} from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { completeSignIn } from '../auth/identity.js';
import { verifyTelegramLogin } from '../auth/telegram.js';
import { hashCode, newCode, sameHash } from '../auth/crypto.js';
import type { EmailTransport } from '../auth/email.js';
import type { KeyValue } from '../auth/kv.js';
import { requireUser, SESSION_COOKIE, type SessionDeps } from '../auth/session.js';
import type { AuthStore } from '../auth/store.js';
import { AppError } from '../errors.js';

export const CODE_TTL_S = 600;
export const RESEND_AFTER_S = 30;
export const MAX_WRONG_CODES = 5;
const STARTS_PER_HOUR_PER_IP = 10;

export type AuthDeps = {
  store: AuthStore;
  kv: KeyValue;
  mail: EmailTransport;
  now: () => Date;
  isProduction: boolean;
  adminEmails: string[];
  appUrl: string;
  /** What `/me` shows for the Telegram connection. Absent: not linked. */
  telegramLink?: (userId: string) => Promise<{ status: string; username: string | null } | null>;
  /** Absent when Telegram is not set up; the Telegram routes then answer 503. */
  telegramBotToken?: string;
};

export const sessionDeps = (deps: AuthDeps): SessionDeps => ({
  store: deps.store,
  now: deps.now,
  isProduction: deps.isProduction,
});

export async function signInResponse(deps: AuthDeps, userId: string, isNewUser: boolean) {
  const profile = await deps.store.getProfile(userId);
  if (!profile) throw new AppError('ERR_INTERNAL', 'Something went wrong on our side.');
  return {
    user: {
      id: profile.user.id,
      role: profile.user.role,
      identities: profile.identities.map(({ provider, subject }) => ({ provider, subject })),
    },
    isNewUser,
  };
}

export const authRoutes =
  (deps: AuthDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    const session = sessionDeps(deps);

    app.post(
      '/auth/email/start',
      {
        schema: {
          body: emailStartSchema,
          response: { 200: emailStartResponseSchema },
        },
      },
      async (request) => {
        const { email, link } = request.body;
        if (link) requireUser(request);

        const starts = await deps.kv.count(`start-ip:${request.ip}`, 3600);
        if (starts > STARTS_PER_HOUR_PER_IP) {
          throw new AppError('ERR_RATE_LIMITED', 'Too many requests. Please wait and try again.');
        }
        if ((await deps.kv.get(`resend:${email}`)) !== null) {
          throw new AppError('ERR_RATE_LIMITED', 'A code was just sent. Wait a few seconds.');
        }

        const code = newCode();
        await deps.kv.set(`code:${email}`, hashCode(email, code), CODE_TTL_S);
        await deps.kv.del(`attempts:${email}`);
        await deps.kv.del(`locked:${email}`);
        await deps.kv.set(`resend:${email}`, '1', RESEND_AFTER_S);
        await deps.mail({
          to: email,
          subject: 'Your DegenGuard sign-in code',
          text: `Your sign-in code is ${code}. It works for 10 minutes. If you did not ask for it, ignore this email.`,
        });
        return {
          sent: true as const,
          expiresInSeconds: CODE_TTL_S,
          resendAllowedInSeconds: RESEND_AFTER_S,
        };
      },
    );

    app.post(
      '/auth/email/verify',
      { schema: { body: emailVerifySchema, response: { 200: signInResponseSchema } } },
      async (request, reply) => {
        const { email, code, link } = request.body;
        if (link) requireUser(request);

        if ((await deps.kv.get(`locked:${email}`)) !== null) {
          throw new AppError('ERR_RATE_LIMITED', 'Too many wrong codes. Ask for a new code.');
        }
        const stored = await deps.kv.get(`code:${email}`);
        if (stored === null || !sameHash(stored, hashCode(email, code))) {
          // Five wrong guesses burn the code, so it cannot be brute-forced.
          if (
            stored !== null &&
            (await deps.kv.count(`attempts:${email}`, CODE_TTL_S)) >= MAX_WRONG_CODES
          ) {
            await deps.kv.del(`code:${email}`);
            await deps.kv.set(`locked:${email}`, '1', CODE_TTL_S);
          }
          throw new AppError('ERR_CODE_INVALID', 'That code is wrong or has expired.');
        }
        await deps.kv.del(`code:${email}`);
        await deps.kv.del(`attempts:${email}`);

        const { userId, isNewUser } = await completeSignIn(session, request, reply, {
          provider: 'email',
          subject: email,
          link,
          admin: deps.adminEmails.includes(email),
        });
        return signInResponse(deps, userId, isNewUser);
      },
    );

    app.post(
      '/auth/telegram/verify',
      { schema: { body: telegramVerifySchema, response: { 200: signInResponseSchema } } },
      async (request, reply) => {
        const { link, ...payload } = request.body;
        if (link) requireUser(request);
        if (deps.telegramBotToken === undefined) {
          throw new AppError('ERR_PROVIDER_UNAVAILABLE', 'Telegram sign-in is not set up.');
        }
        const fields = Object.fromEntries(
          Object.entries(payload).filter((entry): entry is [string, string | number | boolean] =>
            ['string', 'number', 'boolean'].includes(typeof entry[1]),
          ),
        );
        if (!verifyTelegramLogin(fields, deps.telegramBotToken, deps.now())) {
          throw new AppError(
            'ERR_TELEGRAM_HASH_INVALID',
            'Telegram sign-in could not be verified.',
          );
        }
        const { userId, isNewUser } = await completeSignIn(session, request, reply, {
          provider: 'telegram',
          subject: String(payload.id),
          link,
        });
        return signInResponse(deps, userId, isNewUser);
      },
    );

    app.post('/auth/logout', { schema: {} }, async (request, reply) => {
      const auth = requireUser(request);
      await deps.store.revokeSession(auth.sessionId, deps.now());
      void reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.code(204).send();
    });

    app.delete(
      '/me/identities/:id',
      { schema: { params: z.object({ id: z.uuid() }) } },
      async (request, reply) => {
        const auth = requireUser(request);
        const profile = await deps.store.getProfile(auth.user.id);
        // Someone else's identity looks the same as one that does not exist.
        if (!profile?.identities.some((identity) => identity.id === request.params.id)) {
          throw new AppError('ERR_NOT_FOUND', 'Resource not found.');
        }
        if (profile.identities.length <= 1) {
          throw new AppError('ERR_LAST_IDENTITY', 'Keep at least one way to sign in.');
        }
        await deps.store.deleteIdentity(auth.user.id, request.params.id);
        return reply.code(204).send();
      },
    );

    app.get('/me', { schema: { response: { 200: meResponseSchema } } }, async (request) => {
      const auth = requireUser(request);
      const profile = await deps.store.getProfile(auth.user.id);
      if (!profile) throw new AppError('ERR_UNAUTHENTICATED', 'Please sign in to continue.');
      const telegramState = async (userId: string) => {
        const link = deps.telegramLink ? await deps.telegramLink(userId) : null;
        return link
          ? { linked: true, status: link.status, username: link.username }
          : { linked: false, status: null, username: null };
      };
      return {
        user: {
          id: profile.user.id,
          role: profile.user.role,
          displayName: profile.user.displayName,
          createdAt: profile.user.createdAt.toISOString(),
        },
        identities: profile.identities.map((identity) => ({
          id: identity.id,
          provider: identity.provider,
          subject: identity.subject,
          verifiedAt: identity.verifiedAt.toISOString(),
        })),
        settings: profile.settings,
        telegram: await telegramState(auth.user.id),
      };
    });

    app.patch(
      '/me/settings',
      { schema: { body: settingsPatchSchema, response: { 200: meResponseSchema.shape.settings } } },
      async (request) => {
        const auth = requireUser(request);
        await deps.store.updateSettings(auth.user.id, request.body);
        const profile = await deps.store.getProfile(auth.user.id);
        if (!profile) throw new AppError('ERR_UNAUTHENTICATED', 'Please sign in to continue.');
        return profile.settings;
      },
    );

    done();
  };
