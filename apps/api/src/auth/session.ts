import type { FastifyReply, FastifyRequest } from 'fastify';

import { AppError } from '../errors.js';
import { hashToken, newToken } from './crypto.js';
import type { AuthStore, SessionUser } from './store.js';

export const SESSION_COOKIE = 'dg_session';
export const SESSION_DAYS = 30;
// The expiry moves forward at most this often, so reads do not write every time.
const EXTEND_AFTER_MS = 3_600_000;
const DAY_MS = 86_400_000;

export type AuthContext = { user: SessionUser; sessionId: string };

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export type SessionDeps = { store: AuthStore; now: () => Date; isProduction: boolean };

function setCookie(reply: FastifyReply, deps: SessionDeps, token: string) {
  void reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: deps.isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

export async function startSession(
  deps: SessionDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  userId: string,
) {
  const token = newToken();
  await deps.store.createSession({
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(deps.now().getTime() + SESSION_DAYS * DAY_MS),
    ip: request.ip,
    userAgent: request.headers['user-agent']?.slice(0, 200) ?? null,
  });
  setCookie(reply, deps, token);
}

/** Fills `request.auth` from the cookie, extending a session that is in use. */
export async function authenticate(
  deps: SessionDeps,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  request.auth = null;
  const token = request.cookies[SESSION_COOKIE];
  if (!token) return;

  const found = await deps.store.findSession(hashToken(token));
  const now = deps.now();
  if (!found || found.revokedAt !== null || found.expiresAt <= now) return;

  const fresh = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
  if (fresh.getTime() - found.expiresAt.getTime() > EXTEND_AFTER_MS) {
    await deps.store.extendSession(found.id, fresh);
    setCookie(reply, deps, token);
  }
  request.auth = { user: found.user, sessionId: found.id };
}

export function requireUser(request: FastifyRequest): AuthContext {
  if (!request.auth) throw new AppError('ERR_UNAUTHENTICATED', 'Please sign in to continue.');
  return request.auth;
}

export function requireAdmin(request: FastifyRequest): AuthContext {
  const auth = requireUser(request);
  if (auth.user.role !== 'admin') throw new AppError('ERR_FORBIDDEN', 'Not permitted.');
  return auth;
}

/** A row that belongs to someone else looks exactly like one that does not exist. */
export function ownedOr404<T extends { userId: string }>(
  row: T | null | undefined,
  userId: string,
): T {
  if (!row || row.userId !== userId) throw new AppError('ERR_NOT_FOUND', 'Resource not found.');
  return row;
}
