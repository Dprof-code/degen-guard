import type { FastifyInstance } from 'fastify';

import { AppError } from '../errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * State-changing requests must come from our own site (FR-AUTH-06). Reading a token
 * check changes nothing for the caller, so it stays open to scripts and tools.
 */
export function requireSameOrigin(
  app: FastifyInstance,
  options: { appUrl: string; exempt: string[] },
) {
  const allowed = new URL(options.appUrl).origin;
  app.addHook('onRequest', (request, _reply, done) => {
    const path = request.url.split('?')[0] ?? '';
    const open = SAFE_METHODS.has(request.method) || options.exempt.includes(path);
    if (open || request.headers.origin === allowed) {
      done();
      return;
    }
    done(new AppError('ERR_FORBIDDEN', 'This request did not come from our site.'));
  });
}
