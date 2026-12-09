import { randomUUID } from 'node:crypto';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, {
  type FastifyInstance,
  type FastifyRequest,
  type FastifyServerOptions,
  LogController,
} from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import cookie from '@fastify/cookie';
import type { Redis } from 'ioredis';

import { requireSameOrigin } from './auth/origin.js';
import { authenticate } from './auth/session.js';
import { aiRoutes, type AiDeps } from './routes/ai.js';
import { alertRoutes, type AlertDeps } from './routes/alerts.js';
import { discoveryRoutes, type DiscoveryDeps } from './routes/discovery.js';
import { positionRoutes, type PositionDeps } from './routes/positions.js';
import { replayRoutes, type ReplayDeps } from './routes/replay.js';
import { walletHoldingsRoutes, type WalletHoldingsDeps } from './routes/wallet-holdings.js';
import { adminRoutes, type AdminDeps } from './routes/admin.js';
import { watchlistRoutes, type WatchDeps } from './routes/watchlists.js';
import {
  telegramLinkRoutes,
  telegramWebhookRoutes,
  type TelegramDeps,
  type WebhookDeps,
} from './routes/telegram.js';
import { walletRoutes } from './routes/wallet.js';
import { authRoutes, sessionDeps, type AuthDeps } from './routes/auth.js';
import { registerErrorHandling } from './errors.js';
import { systemRoutes, type SystemDeps } from './routes/system.js';
import { tokenRoutes, type TokenDeps } from './routes/tokens.js';

export type AppOptions = {
  logger: FastifyServerOptions['logger'];
  isProduction: boolean;
  system: SystemDeps;
  tokens?: TokenDeps;
  auth?: AuthDeps;
  /** Needs `auth`: every watchlist route requires a signed-in user. */
  watch?: WatchDeps;
  /** Needs `auth`: every alert and notification route requires a signed-in user. */
  alerts?: AlertDeps;
  replay?: ReplayDeps;
  positions?: PositionDeps;
  ai?: AiDeps;
  holdings?: WalletHoldingsDeps;
  admin?: AdminDeps;
  discovery?: DiscoveryDeps;
  /** Needs `auth`: linking a chat requires a signed-in user. */
  telegram?: TelegramDeps;
  /** Webhook mode only. Telegram identifies itself with secrets, not a session. */
  telegramWebhook?: WebhookDeps;
  // Without Redis the limiter counts in memory (tests only).
  rateLimitRedis?: Redis;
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
  // Opt-in per route; the limits are listed in TDD §6.12.
  await app.register(rateLimit, {
    global: false,
    nameSpace: 'degenguard:ratelimit:',
    ...(options.rateLimitRedis ? { redis: options.rateLimitRedis } : {}),
  });

  // Registered before the routes so it can see them.
  if (!options.isProduction) {
    await app.register(swagger, {
      openapi: { info: { title: 'DegenGuard API', version: '1' } },
      transform: jsonSchemaTransform,
    });
    await app.register(swaggerUi, { routePrefix: '/api/docs' });
  }

  await app.register(systemRoutes(options.system), { prefix: '/api/v1' });
  if (options.tokens) {
    await app.register(tokenRoutes(options.tokens), { prefix: '/api/v1' });
  }
  if (options.discovery) {
    await app.register(discoveryRoutes(options.discovery), { prefix: '/api/v1' });
  }
  if (options.auth) {
    const auth = options.auth;
    // Its own scope, so the Origin rule covers account routes and not the open token check.
    await app.register(
      async (scope) => {
        await scope.register(cookie);
        scope.decorateRequest('auth', null);
        requireSameOrigin(scope, { appUrl: auth.appUrl, exempt: [] });
        scope.addHook('preHandler', (request, reply) =>
          authenticate(sessionDeps(auth), request, reply),
        );
        await scope.register(authRoutes(auth));
        await scope.register(walletRoutes(auth));
        if (options.watch) await scope.register(watchlistRoutes(options.watch));
        if (options.alerts) await scope.register(alertRoutes(options.alerts));
        if (options.positions) await scope.register(positionRoutes(options.positions));
        if (options.admin) await scope.register(adminRoutes(options.admin));
        if (options.holdings) await scope.register(walletHoldingsRoutes(options.holdings));
        if (options.ai) await scope.register(aiRoutes(options.ai));
        if (options.replay) await scope.register(replayRoutes(options.replay));
        if (options.telegram) await scope.register(telegramLinkRoutes(options.telegram));
      },
      { prefix: '/api/v1' },
    );
  }
  if (options.telegramWebhook) {
    await app.register(telegramWebhookRoutes(options.telegramWebhook), { prefix: '/api/v1' });
  }
  options.routes?.(app);

  await app.ready();
  return app;
}
