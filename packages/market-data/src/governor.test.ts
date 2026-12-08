import { describe, expect, it } from 'vitest';

import { createCreditGovernor, governorMode, governorPolicy } from './governor.js';
import { createMemoryUsageStore } from './memory-usage-store.js';

const BUDGET = 15_000;

describe('degradation ladder', () => {
  it.each([
    [0, 'normal'],
    [10_499, 'normal'],
    [10_500, 'slow'], // 70 %
    [12_749, 'slow'],
    [12_750, 'restricted'], // 85 %
    [14_250, 'restricted'], // 95 %
    [14_251, 'reduced'],
    [20_000, 'reduced'],
  ])('%i credits → %s', (credits, mode) => {
    expect(governorMode(credits, BUDGET)).toBe(mode);
  });

  it('pauses tier 3 at 90 % and everything but tier 1 above 95 %', () => {
    expect(governorPolicy(governorMode(13_500, BUDGET)).t3IntervalFactor).toBeNull();
    expect(governorPolicy('reduced')).toMatchObject({
      t2IntervalFactor: null,
      discoveryIntervalFactor: null,
      analyzeNewCandidates: false,
    });
  });
});

describe('credit governor', () => {
  function governorAt(time: string, budget = 10) {
    let now = Date.parse(time);
    const { store, published } = createMemoryUsageStore();
    const governor = createCreditGovernor({
      store,
      dailyBudget: () => Promise.resolve(budget),
      now: () => now,
    });
    return {
      store,
      published,
      governor,
      moveTo: (next: string) => (now = Date.parse(next)),
    };
  }

  it('charges credits only for successful responses', async () => {
    const { governor, store } = governorAt('2026-12-08T10:00:00Z');

    for (const outcome of ['success', 'invalid', 'error', 'rate_limited'] as const) {
      await governor.record(outcome);
    }

    expect(await store.read('2026-12-08')).toEqual({
      calls: 4,
      credits: 2,
      errors: 2,
      rateLimited: 1,
    });
  });

  it('publishes the mode until the end of the UTC day', async () => {
    const { governor, published } = governorAt('2026-12-08T23:00:00Z');

    for (let i = 0; i < 10; i++) await governor.record('success');

    expect(published.map((entry) => entry.mode).slice(5)).toEqual([
      'normal',
      'slow',
      'slow',
      'restricted',
      'reduced',
    ]);
    expect(published.at(-1)?.expiresAtMs).toBe(Date.parse('2026-12-09T00:00:00Z'));
  });

  it('starts each UTC day from zero', async () => {
    const { governor, published, moveTo } = governorAt('2026-12-08T23:59:59Z', 1);
    await governor.record('success');
    moveTo('2026-12-09T00:00:01Z');
    await governor.record('error');

    expect(published.map((entry) => entry.mode)).toEqual(['reduced', 'normal']);
  });
});
