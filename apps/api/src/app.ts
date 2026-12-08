import { randomUUID } from 'node:crypto';
import Fastify, {
  type FastifyInstance,
  type FastifyRequest,
  type FastifyServerOptions,
  LogController,
} from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';

import { registerErrorHandling } from './errors.js';

export type AppOptions = {
  logger: FastifyServerOptions['logger'];
  isProduction: boolean;
  routes?: (app: FastifyInstance) => void;
};

export function loggerOptions(level: string) {
  return {
    level,
    serializers: {
      // Query strings can carry tokens, so only the path is logged.
      req: (request: FastifyRequest) => ({
        method: request.method,
        url: request.url.split('?')[0],
        remoteAddress: request.ip,
      }),
    },
  };
}

export async function buildApp(options: AppOptions) {
  const app = Fastify({
    logger: options.logger ?? false,
    genReqId: () => randomUUID(),
    logController: new LogController({ requestIdLogLabel: 'requestId' }),
    // In production Caddy is the single proxy in front of the API.
    trustProxy: options.isProduction ? (_address, hop) => hop < 1 : false,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id);
  });
  registerErrorHandling(app);
  options.routes?.(app);

  await app.ready();
  return app;
}
