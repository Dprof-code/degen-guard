import { Tier } from '@degenguard/shared';

type Intervals = Record<Tier, number>;

export type ScheduleWatchDeps = {
  readIntervals: () => Promise<{ pools: Intervals; discoveryMin: number }>;
  /** Registers the schedules again; safe to repeat, it updates them in place. */
  register: (pools: Intervals, discoveryMin: number) => Promise<unknown>;
  onError: (error: unknown) => void;
};

/**
 * Repeating jobs are registered with an interval when the worker starts. This notices an
 * operator changing one of those settings and registers them again, so the change takes effect
 * within one check (FR-CFG-02) without a restart. Call `check` every 30 seconds or so.
 */
export function createScheduleWatch(
  deps: ScheduleWatchDeps,
  initial: { pools: Intervals; discoveryMin: number },
) {
  let current = initial;
  const same = (a: typeof initial, b: typeof initial) =>
    a.discoveryMin === b.discoveryMin && Tier.every((t) => a.pools[t] === b.pools[t]);

  return {
    async check(): Promise<boolean> {
      try {
        const next = await deps.readIntervals();
        if (same(current, next)) return false;
        await deps.register(next.pools, next.discoveryMin);
        current = next;
        return true;
      } catch (error) {
        // The old schedules keep running; the next check tries again.
        deps.onError(error);
        return false;
      }
    },
  };
}
