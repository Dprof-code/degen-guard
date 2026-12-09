import { describe, expect, it } from 'vitest';

import { createThrottle, type CounterStore } from './throttle.js';

/** Counters in memory. Windows never expire here: each test is one window. */
function memoryCounters(ttlMs = 600_000): CounterStore & { data: Map<string, number> } {
  const data = new Map<string, number>();
  const claimed = new Set<string>();
  return {
    data,
    incr: (key) => {
      const count = (data.get(key) ?? 0) + 1;
      data.set(key, count);
      return Promise.resolve({ count, ttlMs });
    },
    claim: (key) => {
      if (claimed.has(key)) return Promise.resolve(false);
      claimed.add(key);
      return Promise.resolve(true);
    },
    get: (key) => Promise.resolve(data.get(key) ?? 0),
    clear: (key) => {
      data.delete(key);
      return Promise.resolve();
    },
  };
}

const make = () => {
  const store = memoryCounters();
  return { store, throttle: createThrottle(store, { max: 10, windowSeconds: 600 }) };
};

describe('createThrottle', () => {
  it('lets the first ten messages through', async () => {
    const { throttle } = make();
    for (let i = 0; i < 10; i += 1)
      expect(await throttle.admit('u1', false)).toEqual({ send: true });
  });

  it('holds back the eleventh and asks for a digest once, after the window', async () => {
    const { throttle } = make();
    for (let i = 0; i < 10; i += 1) await throttle.admit('u1', false);
    expect(await throttle.admit('u1', false)).toEqual({ send: false, digestInMs: 601_000 });
    expect(await throttle.admit('u1', false)).toEqual({ send: false, digestInMs: null });
  });

  it('counts what it held back', async () => {
    const { throttle } = make();
    for (let i = 0; i < 15; i += 1) await throttle.admit('u1', false);
    expect(await throttle.digestCount('u1')).toBe(5);
    await throttle.clearDigest('u1');
    expect(await throttle.digestCount('u1')).toBe(0);
  });

  it('never holds back a critical event, even over the limit, and does not count it for the digest', async () => {
    const { throttle } = make();
    for (let i = 0; i < 12; i += 1) await throttle.admit('u1', false);
    expect(await throttle.admit('u1', true)).toEqual({ send: true });
    expect(await throttle.digestCount('u1')).toBe(2);
  });

  it('keeps users apart', async () => {
    const { throttle } = make();
    for (let i = 0; i < 12; i += 1) await throttle.admit('u1', false);
    expect(await throttle.admit('u2', false)).toEqual({ send: true });
  });
});
