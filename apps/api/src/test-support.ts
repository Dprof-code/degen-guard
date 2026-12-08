import type { SystemDeps } from './routes/system.js';

/** Healthy in-memory dependencies, so tests need no database or Redis. */
export function fakeSystem(overrides: Partial<SystemDeps> = {}): SystemDeps {
  return {
    dataMode: 'replay',
    pingDb: () => Promise.resolve(),
    pingRedis: () => Promise.resolve(),
    readRedis: () => Promise.resolve(null),
    readTierIntervals: () => Promise.resolve({ t1: 30, t2: 120, t3: 600 }),
    now: () => new Date('2026-12-08T12:00:30Z'),
    ...overrides,
  };
}
