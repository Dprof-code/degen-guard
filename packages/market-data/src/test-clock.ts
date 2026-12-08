import type { Clock } from './clock.js';

/** Time moves only when something sleeps or the test advances it. */
export function createTestClock(start = Date.parse('2026-12-08T12:00:00Z')) {
  let current = start;
  const waiting: { at: number; resolve: () => void }[] = [];

  const clock: Clock & { advance: (ms: number) => void } = {
    now: () => current,
    advance(ms) {
      current += ms;
    },
    sleep(ms) {
      return new Promise((resolve) => {
        waiting.push({ at: current + ms, resolve });
        // Wake the earliest sleeper once every other task has had a turn.
        setImmediate(() => {
          waiting.sort((a, b) => a.at - b.at);
          const next = waiting.shift();
          if (!next) return;
          current = Math.max(current, next.at);
          next.resolve();
        });
      });
    },
  };
  return clock;
}
