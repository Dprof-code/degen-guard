import { describe, expect, it } from 'vitest';

import { createTestClock } from './test-clock.js';
import { createMemoryTokenBucket, createRateLimiter } from './token-bucket.js';

const RATE = 400;

/** The largest number of grants found in any 60 s window. */
function busiestMinute(times: number[]): number {
  let start = 0;
  let busiest = 0;
  for (const [end, time] of times.entries()) {
    while (time - (times[start] ?? time) >= 60_000) start += 1;
    busiest = Math.max(busiest, end - start + 1);
  }
  return busiest;
}

function limiterWith(rate = RATE) {
  const clock = createTestClock();
  const limiter = createRateLimiter(createMemoryTokenBucket(), () => rate, clock);
  return { clock, limiter };
}

describe('rate limiter', () => {
  it('never exceeds the rate across 1,000 queued calls', async () => {
    const { clock, limiter } = limiterWith();
    const start = clock.now();
    const granted: number[] = [];
    let queued = 1000;

    // 50 workers drain the queue, far more than the concurrency in MONITORING §6.
    await Promise.all(
      Array.from({ length: 50 }, async () => {
        while (queued > 0) {
          queued -= 1;
          const result = await limiter.acquire(10 * 60_000);
          if (result.ok) granted.push(clock.now());
        }
      }),
    );
    granted.sort((a, b) => a - b);

    expect(granted).toHaveLength(1000);
    expect(busiestMinute(granted)).toBeLessThanOrEqual(RATE);
    // It also uses most of the allowance instead of crawling.
    expect((granted.at(-1) ?? 0) - start).toBeLessThan(3 * 60_000);
  });

  it('stays within the rate when it starts full after being idle', async () => {
    const { clock, limiter } = limiterWith();
    await limiter.acquire(0);
    clock.advance(3_600_000);
    const granted: number[] = [];

    for (let i = 0; i < 600; i++) {
      if ((await limiter.acquire(60_000)).ok) granted.push(clock.now());
    }

    expect(busiestMinute(granted)).toBeLessThanOrEqual(RATE);
  });

  it('refuses instead of waiting longer than allowed', async () => {
    const { limiter } = limiterWith(10);
    await limiter.acquire(0);

    const result = await limiter.acquire(1_000);

    expect(result).toMatchObject({ ok: false });
  });

  it('keeps short windows small with a custom burst', async () => {
    // Jupiter allows 10 requests in any 10 s.
    const clock = createTestClock();
    const limiter = createRateLimiter(createMemoryTokenBucket(2), () => 48, clock);
    const granted: number[] = [];

    for (let i = 0; i < 100; i++) {
      if ((await limiter.acquire(60_000)).ok) granted.push(clock.now());
    }
    const busiest10s = Math.max(
      ...granted.map((from) => granted.filter((t) => t >= from && t - from < 10_000).length),
    );

    expect(busiest10s).toBeLessThanOrEqual(10);
    expect(busiestMinute(granted)).toBeLessThanOrEqual(48);
  });

  it('grants nothing while paused, and no burst afterwards', async () => {
    const { clock, limiter } = limiterWith();
    await limiter.pause(30_000);

    expect(await limiter.acquire(0)).toEqual({ ok: false, retryAfterMs: 30_000 });

    clock.advance(30_000);
    expect(await limiter.acquire(0)).toMatchObject({ ok: false });
    expect(await limiter.acquire(1_000)).toEqual({ ok: true });
  });
});
