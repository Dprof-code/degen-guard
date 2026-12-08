import { describe, expect, it } from 'vitest';

import { buildApp } from './app.js';
import { fakeSystem } from './test-support.js';

const build = (isProduction: boolean) =>
  buildApp({ logger: false, isProduction, system: fakeSystem() });

describe('API docs', () => {
  it('serves Swagger UI and the OpenAPI document outside production', async () => {
    const app = await build(false);
    const ui = await app.inject('/api/docs/');
    const spec = await app.inject('/api/docs/json');

    expect(ui.statusCode).toBe(200);
    expect(ui.body).toContain('swagger-ui');
    expect(Object.keys(spec.json<{ paths: object }>().paths)).toEqual(
      expect.arrayContaining(['/api/v1/health', '/api/v1/system/status']),
    );
  });

  it('does not exist in production', async () => {
    const app = await build(true);

    expect((await app.inject('/api/docs/')).statusCode).toBe(404);
    expect((await app.inject('/api/docs/json')).statusCode).toBe(404);
  });
});
