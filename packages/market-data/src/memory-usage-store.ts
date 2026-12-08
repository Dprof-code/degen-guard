import type { GovernorMode } from '@degenguard/shared';

import type { Usage, UsageStore } from './governor.js';

const EMPTY: Usage = { calls: 0, credits: 0, errors: 0, rateLimited: 0 };

/** For tests. */
export function createMemoryUsageStore() {
  const days = new Map<string, Usage>();
  const published: { mode: GovernorMode; expiresAtMs: number }[] = [];

  const store: UsageStore = {
    add(day, delta) {
      const before = days.get(day) ?? EMPTY;
      const after = {
        calls: before.calls + delta.calls,
        credits: before.credits + delta.credits,
        errors: before.errors + delta.errors,
        rateLimited: before.rateLimited + delta.rateLimited,
      };
      days.set(day, after);
      return Promise.resolve(after);
    },
    read: (day) => Promise.resolve(days.get(day) ?? EMPTY),
    publishMode(mode, expiresAtMs) {
      published.push({ mode, expiresAtMs });
      return Promise.resolve();
    },
  };
  return { store, published };
}
