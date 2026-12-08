import type { GovernorMode } from '@degenguard/shared';

export type Usage = { calls: number; credits: number; errors: number; rateLimited: number };

export type UsageStore = {
  /** Adds to a UTC day's counters and returns the new totals. */
  add: (day: string, delta: Usage) => Promise<Usage>;
  read: (day: string) => Promise<Usage>;
  publishMode: (mode: GovernorMode, expiresAtMs: number) => Promise<void>;
};

/** Ladder of MONITORING §3.2, applied to the daily credit budget. */
export function governorMode(creditsUsed: number, dailyBudget: number): GovernorMode {
  const used = creditsUsed / dailyBudget;
  if (used > 0.95) return 'reduced';
  if (used >= 0.85) return 'restricted';
  if (used >= 0.7) return 'slow';
  return 'normal';
}

export type GovernorPolicy = {
  // Multiplier on the refresh interval; null means paused. Tier 1 is never slowed.
  t2IntervalFactor: number | null;
  t3IntervalFactor: number | null;
  discoveryIntervalFactor: number | null;
  analyzeNewCandidates: boolean;
};

const POLICIES: Record<GovernorMode, GovernorPolicy> = {
  normal: {
    t2IntervalFactor: 1,
    t3IntervalFactor: 1,
    discoveryIntervalFactor: 1,
    analyzeNewCandidates: true,
  },
  slow: {
    t2IntervalFactor: 1,
    t3IntervalFactor: 2,
    discoveryIntervalFactor: 2,
    analyzeNewCandidates: true,
  },
  restricted: {
    t2IntervalFactor: 2,
    t3IntervalFactor: null,
    discoveryIntervalFactor: 2,
    analyzeNewCandidates: false,
  },
  reduced: {
    t2IntervalFactor: null,
    t3IntervalFactor: null,
    discoveryIntervalFactor: null,
    analyzeNewCandidates: false,
  },
};

export const governorPolicy = (mode: GovernorMode): GovernorPolicy => POLICIES[mode];

/** `invalid` is a 200 we could not read: it still costs a credit. */
export type CallOutcome = 'success' | 'invalid' | 'error' | 'rate_limited';

export type CreditGovernor = { record: (outcome: CallOutcome) => Promise<void> };

export const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10);

export function createCreditGovernor(options: {
  store: UsageStore;
  dailyBudget: () => Promise<number>;
  now: () => number;
}): CreditGovernor {
  return {
    async record(outcome) {
      const now = options.now();
      const day = utcDay(now);
      const totals = await options.store.add(day, {
        calls: 1,
        // Only successful requests use credits.
        credits: outcome === 'success' || outcome === 'invalid' ? 1 : 0,
        errors: outcome === 'error' || outcome === 'invalid' ? 1 : 0,
        rateLimited: outcome === 'rate_limited' ? 1 : 0,
      });
      const endOfDay = Date.parse(`${day}T00:00:00Z`) + 86_400_000;
      await options.store.publishMode(
        governorMode(totals.credits, await options.dailyBudget()),
        endOfDay,
      );
    },
  };
}
