import { AI } from '@degenguard/shared';

/** Counters behind the per-user and global limits. The API backs this with Redis (FR-AI-06). */
export type BudgetStore = {
  /** Adds one to a counter that expires after `windowSec`, and returns the new count. */
  hit: (key: string, windowSec: number) => Promise<number>;
  tokensToday: (day: string) => Promise<number>;
  addTokens: (day: string, tokens: number) => Promise<void>;
};

export class AiUnavailableError extends Error {
  readonly code = 'ERR_AI_UNAVAILABLE';
}
export class AiQuotaError extends Error {
  readonly code = 'ERR_AI_QUOTA';
}

/** `system` is the worker explaining an alert event: it counts toward the daily budget only. */
export type Actor = { kind: 'user' | 'guest' | 'system'; id: string };

export type Limits = {
  enabled: boolean;
  userRequestsPerHour: number;
  guestRequestsPerHour: number;
  dailyTokenBudget: number;
};

export const DEFAULT_LIMITS: Limits = {
  enabled: AI.enabled,
  userRequestsPerHour: AI.userRequestsPerHour,
  guestRequestsPerHour: AI.guestRequestsPerHour,
  dailyTokenBudget: AI.dailyTokenBudget,
};

export const dayKey = (now: Date) => now.toISOString().slice(0, 10);

/** Runs before any model call: kill switch, then the daily budget, then this actor's hourly limit. */
export async function guard(
  store: BudgetStore,
  limits: Limits,
  actor: Actor,
  now: Date,
): Promise<void> {
  if (!limits.enabled) throw new AiUnavailableError('AI explanations are switched off.');
  if ((await store.tokensToday(dayKey(now))) >= limits.dailyTokenBudget) {
    throw new AiQuotaError('The daily AI budget is used up.');
  }
  if (actor.kind === 'system') return;
  const allowed = actor.kind === 'user' ? limits.userRequestsPerHour : limits.guestRequestsPerHour;
  const count = await store.hit(`ai:${actor.kind}:${actor.id}`, 3600);
  if (count > allowed)
    throw new AiQuotaError('You have asked for too many explanations this hour.');
}

/** In-memory counters for tests. */
export function memoryBudget(): BudgetStore & { counts: Map<string, number> } {
  const counts = new Map<string, number>();
  const tokens = new Map<string, number>();
  return {
    counts,
    hit(key) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return Promise.resolve(counts.get(key) ?? 0);
    },
    tokensToday: (day) => Promise.resolve(tokens.get(day) ?? 0),
    addTokens(day, n) {
      tokens.set(day, (tokens.get(day) ?? 0) + n);
      return Promise.resolve();
    },
  };
}

/** The few Redis commands the counters need, so this package does not depend on a Redis client. */
export type RedisLike = {
  incr: (key: string) => Promise<number>;
  incrby: (key: string, by: number) => Promise<number>;
  expire: (key: string, seconds: number) => Promise<unknown>;
  get: (key: string) => Promise<string | null>;
};

const DAY_SECONDS = 2 * 86_400;

export function redisBudget(redis: RedisLike): BudgetStore {
  return {
    async hit(key, windowSec) {
      const count = await redis.incr(key);
      // The window starts at the first request, so the counter cleans itself up.
      if (count === 1) await redis.expire(key, windowSec);
      return count;
    },
    async tokensToday(day) {
      return Number((await redis.get(`ai:tokens:${day}`)) ?? 0);
    },
    async addTokens(day, tokens) {
      if (tokens <= 0) return;
      const key = `ai:tokens:${day}`;
      const total = await redis.incrby(key, tokens);
      if (total === tokens) await redis.expire(key, DAY_SECONDS);
    },
  };
}
