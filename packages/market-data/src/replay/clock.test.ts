import { describe, expect, it } from 'vitest';

import { createReplayClock } from './clock.js';

const START = Date.parse('2026-12-09T12:00:00Z');

describe('createReplayClock', () => {
  it('runs at real speed with a speed of 1', () => {
    let real = START;
    const clock = createReplayClock({ startedAt: START, speed: 1, realNow: () => real });
    expect(clock.now()).toBe(START);
    real += 30_000;
    expect(clock.now()).toBe(START + 30_000);
    expect(clock.elapsedMs()).toBe(30_000);
  });

  it('runs faster by the speed: 6 real seconds at 10x are one replay minute', () => {
    let real = START;
    const clock = createReplayClock({ startedAt: START, speed: 10, realNow: () => real });
    real += 6_000;
    expect(clock.elapsedMs()).toBe(60_000);
    expect(clock.now()).toBe(START + 60_000);
  });

  it('never runs backwards if the real clock does', () => {
    const clock = createReplayClock({ startedAt: START, speed: 5, realNow: () => START - 1_000 });
    expect(clock.elapsedMs()).toBe(0);
  });

  it('refuses a speed that is zero, negative or not a number', () => {
    for (const speed of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => createReplayClock({ startedAt: START, speed, realNow: () => START })).toThrow();
    }
  });
});
