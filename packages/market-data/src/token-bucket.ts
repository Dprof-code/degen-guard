import type { Clock } from './clock.js';

export type TokenBucket = {
  /** Takes one token. Returns 0 when granted, otherwise how long to wait in ms. */
  take: (ratePerMinute: number, now: number) => Promise<number>;
  /** Refuses every request until the given time (after an HTTP 429). */
  pause: (untilMs: number) => Promise<void>;
};

export type BucketState = { tokens: number; at: number; pausedUntil: number };

// A small burst plus a refill reduced by the same amount keeps every 60 s window
// at or under the configured rate.
export function burstSize(ratePerMinute: number): number {
  return Math.max(1, Math.floor(ratePerMinute / 10));
}

/** The bucket rule. The Redis script in redis-token-bucket.ts must stay identical. */
export function bucketStep(
  state: BucketState | undefined,
  ratePerMinute: number,
  now: number,
  burst: number = burstSize(ratePerMinute),
): { state: BucketState; waitMs: number } {
  const perMs = (ratePerMinute - burst) / 60_000;
  const previous = state ?? { tokens: burst, at: now, pausedUntil: 0 };

  if (now < previous.pausedUntil) {
    return { state: previous, waitMs: Math.ceil(previous.pausedUntil - now) };
  }

  let tokens = Math.min(burst, previous.tokens + Math.max(0, now - previous.at) * perMs);
  let waitMs = 0;
  if (tokens >= 1 - 1e-9) tokens -= 1;
  else waitMs = Math.ceil((1 - tokens) / perMs);

  return {
    state: { tokens, at: Math.max(previous.at, now), pausedUntil: previous.pausedUntil },
    waitMs,
  };
}

/** `burst` suits providers that also limit short windows; it defaults to 10 % of the rate. */
export function createMemoryTokenBucket(burst?: number): TokenBucket {
  let state: BucketState | undefined;

  return {
    take(ratePerMinute, now) {
      const next = bucketStep(state, ratePerMinute, now, burst);
      state = next.state;
      return Promise.resolve(next.waitMs);
    },
    pause(untilMs) {
      // Empty the bucket so there is no burst the moment the pause ends.
      state = {
        tokens: 0,
        at: untilMs,
        pausedUntil: Math.max(untilMs, state?.pausedUntil ?? 0),
      };
      return Promise.resolve();
    },
  };
}

export type RateLimiter = {
  /** Waits for a token. Returns the remaining wait when it would exceed `maxWaitMs`. */
  acquire: (maxWaitMs: number) => Promise<{ ok: true } | { ok: false; retryAfterMs: number }>;
  pause: (durationMs: number) => Promise<void>;
};

export function createRateLimiter(
  bucket: TokenBucket,
  ratePerMinute: () => number,
  clock: Clock,
): RateLimiter {
  return {
    async acquire(maxWaitMs) {
      const deadline = clock.now() + maxWaitMs;
      for (;;) {
        const waitMs = await bucket.take(ratePerMinute(), clock.now());
        if (waitMs === 0) return { ok: true };
        if (clock.now() + waitMs > deadline) return { ok: false, retryAfterMs: waitMs };
        await clock.sleep(waitMs);
      }
    },
    pause: (durationMs) => bucket.pause(clock.now() + durationMs),
  };
}
