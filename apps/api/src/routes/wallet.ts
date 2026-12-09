import { randomBytes } from 'node:crypto';

import {
  buildSiwsMessage,
  parseSiwsMessage,
  SIWS_TTL_S,
  verifySolanaSignature,
} from '@degenguard/solana';
import {
  signInResponseSchema,
  walletNonceResponseSchema,
  walletNonceSchema,
  walletVerifySchema,
} from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { completeSignIn } from '../auth/identity.js';
import { requireUser } from '../auth/session.js';
import { AppError } from '../errors.js';
import { sessionDeps, signInResponse, type AuthDeps } from './auth.js';

const NONCES_PER_HOUR_PER_IP = 30;
const iso = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

export const walletRoutes =
  (deps: AuthDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    const session = sessionDeps(deps);
    const url = new URL(deps.appUrl);

    app.post(
      '/auth/wallet/nonce',
      { schema: { body: walletNonceSchema, response: { 200: walletNonceResponseSchema } } },
      async (request) => {
        if ((await deps.kv.count(`nonce-ip:${request.ip}`, 3600)) > NONCES_PER_HOUR_PER_IP) {
          throw new AppError('ERR_RATE_LIMITED', 'Too many requests. Please wait and try again.');
        }
        const { publicKey } = request.body;
        const now = deps.now();
        const expires = new Date(now.getTime() + SIWS_TTL_S * 1000);
        const nonce = randomBytes(16).toString('hex');
        await deps.kv.set(`nonce:${nonce}`, publicKey, SIWS_TTL_S);
        return {
          nonce,
          message: buildSiwsMessage({
            domain: url.host,
            uri: url.origin,
            publicKey,
            nonce,
            issuedAt: iso(now),
            expirationTime: iso(expires),
          }),
          expiresAt: iso(expires),
        };
      },
    );

    app.post(
      '/auth/wallet/verify',
      { schema: { body: walletVerifySchema, response: { 200: signInResponseSchema } } },
      async (request, reply) => {
        const { publicKey, message, signature, link } = request.body;
        if (link) requireUser(request);

        const bad = () =>
          new AppError('ERR_SIGNATURE_INVALID', 'The signature could not be verified.');
        const fields = parseSiwsMessage(message);
        if (!fields || fields.publicKey !== publicKey) throw bad();
        // A message written for another site is never accepted here.
        if (fields.domain !== url.host || fields.uri !== url.origin) throw bad();

        // Taken once: the nonce is gone whatever happens next.
        const owner = await deps.kv.get(`nonce:${fields.nonce}`);
        await deps.kv.del(`nonce:${fields.nonce}`);
        const expired = new AppError(
          'ERR_NONCE_EXPIRED',
          'This sign-in request expired. Try again.',
        );
        if (owner === null) throw expired;
        if (owner !== publicKey) throw bad();
        if (Date.parse(fields.expirationTime) <= deps.now().getTime()) throw expired;

        if (!verifySolanaSignature(publicKey, message, signature)) throw bad();

        const { userId, isNewUser } = await completeSignIn(session, request, reply, {
          provider: 'wallet',
          subject: publicKey,
          link,
        });
        return signInResponse(deps, userId, isNewUser);
      },
    );

    done();
  };
