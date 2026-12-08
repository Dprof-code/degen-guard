import { errorEnvelopeSchema } from '@degenguard/validation';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { buildApp } from './app.js';
import { AppError, registerErrorHandling } from './errors.js';
import type { SystemDeps } from './routes/system.js';

const system: SystemDeps = {
  dataMode: 'replay',
  pingDb: () => Promise.resolve(),
  pingRedis: () => Promise.resolve(),
  readRedis: () => Promise.resolve(null),
  readTierIntervals: () => Promise.resolve({ t1: 30, t2: 120, t3: 600 }),
  now: () => new Date(),
};

function appWithFailingRoutes() {
  const app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandling(app);
  app.get('/boom', () => {
    throw new Error('password=hunter2');
  });
  app.get('/known', () => {
    throw new AppError('ERR_LIMIT_REACHED', 'Too many lists.', { limit: 5 });
  });
  app.post('/typed', { schema: { body: z.object({ mint: z.string() }) } }, () => ({}));
  return app;
}

describe('error envelope', () => {
  it('answers an unknown route with ERR_NOT_FOUND and a request id', async () => {
    const app = await buildApp({ logger: false, isProduction: false, system });
    const response = await app.inject('/api/v1/nope');
    const body = errorEnvelopeSchema.parse(response.json());

    expect(response.statusCode).toBe(404);
    expect(body.error.code).toBe('ERR_NOT_FOUND');
    expect(response.headers['x-request-id']).toBe(body.error.requestId);
  });

  it('keeps the code, status and details of a known error', async () => {
    const response = await appWithFailingRoutes().inject('/known');

    expect(response.statusCode).toBe(409);
    expect(errorEnvelopeSchema.parse(response.json()).error).toMatchObject({
      code: 'ERR_LIMIT_REACHED',
      details: { limit: 5 },
    });
  });

  it('never exposes an internal error message', async () => {
    const response = await appWithFailingRoutes().inject('/boom');

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('hunter2');
    expect(errorEnvelopeSchema.parse(response.json()).error.code).toBe('ERR_INTERNAL');
  });

  it('names the invalid fields', async () => {
    const response = await appWithFailingRoutes().inject({
      method: 'POST',
      url: '/typed',
      payload: { mint: 5 },
    });

    expect(response.statusCode).toBe(422);
    expect(errorEnvelopeSchema.parse(response.json()).error.details).toMatchObject({
      fields: [{ field: 'mint' }],
    });
  });

  it('treats unreadable JSON as a validation error', async () => {
    const response = await appWithFailingRoutes().inject({
      method: 'POST',
      url: '/typed',
      headers: { 'content-type': 'application/json' },
      payload: '{nope',
    });

    expect(response.statusCode).toBe(422);
    expect(errorEnvelopeSchema.parse(response.json()).error.code).toBe('ERR_VALIDATION');
  });
});

describe('client address', () => {
  it.each([
    { isProduction: true, expected: '203.0.113.9' },
    { isProduction: false, expected: '127.0.0.1' },
  ])('trusts one proxy hop only in production ($isProduction)', async (scenario) => {
    const app = await buildApp({
      logger: false,
      isProduction: scenario.isProduction,
      system,
      routes: (instance) => {
        instance.get('/ip', (request) => ({ ip: request.ip }));
      },
    });
    const response = await app.inject({
      url: '/ip',
      // The left-most entry is whatever the client claimed.
      headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.9' },
    });

    expect(response.json()).toEqual({ ip: scenario.expected });
  });
});
