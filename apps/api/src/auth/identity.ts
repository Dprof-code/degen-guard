import type { IdentityProvider } from '@degenguard/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { AppError } from '../errors.js';
import { requireUser, startSession, type SessionDeps } from './session.js';
import type { AuthStore } from './store.js';

type SignInDeps = SessionDeps & { store: AuthStore };

/**
 * The last step of every sign-in method, once the identity is proven: find or create the
 * account and start a session, or (link mode) attach the identity to the signed-in user.
 * Returns the user and whether the account is new.
 */
export async function completeSignIn(
  deps: SignInDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  identity: { provider: IdentityProvider; subject: string; link: boolean; admin?: boolean },
): Promise<{ userId: string; isNewUser: boolean }> {
  const { provider, subject, link, admin = false } = identity;
  const existing = await deps.store.findIdentity(provider, subject);

  if (link) {
    const current = requireUser(request);
    if (existing && existing.userId !== current.user.id) {
      throw new AppError('ERR_IDENTITY_IN_USE', 'That sign-in method belongs to another account.');
    }
    if (!existing) await deps.store.addIdentity(current.user.id, provider, subject);
    if (admin) await deps.store.setRole(current.user.id, 'admin');
    return { userId: current.user.id, isNewUser: false };
  }

  if (existing) {
    if (admin) await deps.store.setRole(existing.userId, 'admin');
    await startSession(deps, request, reply, existing.userId);
    return { userId: existing.userId, isNewUser: false };
  }
  const user = await deps.store.createUser({ provider, subject, role: admin ? 'admin' : 'user' });
  await startSession(deps, request, reply, user.id);
  return { userId: user.id, isNewUser: true };
}
