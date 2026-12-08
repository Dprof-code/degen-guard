import { GOVERNOR_MODE_KEY, HEARTBEAT_KEY } from '@degenguard/shared';
import { healthResponseSchema, systemStatusResponseSchema } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { buildApp } from '../app.js';
import { tierIntervals } from '../tier-intervals.js';
import type { SystemDeps } from './system.js';

const now = new Date('2026-12-08T12:00:30Z');
const down = () => Promise.reject(new Error('down'));

function appWith(overrides: Partial<SystemDeps> = {}, stored: Record<string, string> = {}) {
  const system: SystemDeps = {
    dataMode: 'replay',
    pingDb: () => Promise.resolve(),
    pingRedis: () => Promise.resolve(),
    readRedis: (key) => Promise.resolve(stored[key] ?? null),
    readTierIntervals: () => Promise.resolve(tierIntervals([])),
    now: () => now,
    ...overrides,
  };
  return buildApp({ logger: false, isProduction: false, system });
}

describe('GET /api/v1/health', () => {
  it('reports healthy dependencies and the heartbeat age', async () => {
    const app = await appWith({}, { [HEARTBEAT_KEY]: '2026-12-08T12:00:20Z' });
    const response = await app.inject('/api/v1/health');

    expect(response.statusCode).toBe(200);
    expect(healthResponseSchema.parse(response.json())).toEqual({
      ok: true,
      db: true,
      redis: true,
      workerHeartbeatAgeS: 10,
    });
  });

  it('reports a missing worker as unknown without failing the API', async () => {
    const response = await (await appWith()).inject('/api/v1/health');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ ok: true, workerHeartbeatAgeS: null });
  });

  it.each([
    { name: 'database', overrides: { pingDb: down }, expected: { db: false, redis: true } },
    { name: 'redis', overrides: { pingRedis: down }, expected: { db: true, redis: false } },
  ])('answers 503 when the $name is down', async ({ overrides, expected }) => {
    const response = await (await appWith(overrides)).inject('/api/v1/health');

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ ok: false, ...expected });
  });
});

describe('GET /api/v1/system/status', () => {
  it('shows the data mode, normal governor and tier intervals', async () => {
    const response = await (await appWith()).inject('/api/v1/system/status');

    expect(systemStatusResponseSchema.parse(response.json())).toEqual({
      dataMode: 'replay',
      governorMode: 'normal',
      degraded: false,
      tierIntervals: { t1: 30, t2: 120, t3: 600 },
    });
  });

  it('reports a restricted governor as degraded', async () => {
    const app = await appWith({}, { [GOVERNOR_MODE_KEY]: 'restricted' });
    const response = await app.inject('/api/v1/system/status');

    expect(response.json()).toMatchObject({ governorMode: 'restricted', degraded: true });
  });

  it('prefers a stored interval over the default', () => {
    expect(tierIntervals([{ key: 'tiers.t1_pool_refresh_s', value: '45' }])).toMatchObject({
      t1: 45,
      t2: 120,
    });
  });
});
