import { errorEnvelopeSchema } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { buildApp } from './app.js';
import { fakeSystem } from './test-support.js';

describe('rate limiting', () => {
  it('answers ERR_RATE_LIMITED with Retry-After on a route that opts in', async () => {
    const app = await buildApp({
      logger: false,
      isProduction: false,
      system: fakeSystem(),
      routes: (instance) => {
        instance.get(
          '/limited',
          { config: { rateLimit: { max: 1, timeWindow: '1 minute' } } },
          () => ({}),
        );
      },
    });

    expect((await app.inject('/limited')).statusCode).toBe(200);
    const response = await app.inject('/limited');

    expect(response.statusCode).toBe(429);
    expect(response.headers['retry-after']).toBeDefined();
    expect(errorEnvelopeSchema.parse(response.json()).error.code).toBe('ERR_RATE_LIMITED');
  });

  it('does not limit the health check', async () => {
    const app = await buildApp({ logger: false, isProduction: false, system: fakeSystem() });
    const statuses = [];
    for (let i = 0; i < 200; i++) statuses.push((await app.inject('/api/v1/health')).statusCode);

    expect(new Set(statuses)).toEqual(new Set([200]));
  });
});
