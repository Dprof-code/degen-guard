/** Refresh intervals of monitoring tier T1 (MONITORING §4), in seconds. */
export const T1_SCHEDULE_S = {
  pools: 30,
  candles: 5 * 60,
  trades: 5 * 60,
  security: 30 * 60,
  holders: 60 * 60,
  // MONITORING gives no cadence for exit quotes; they follow the candles.
  quotes: 5 * 60,
} as const;

export type RecordTask = keyof typeof T1_SCHEDULE_S;
export type Tick = { atS: number; tasks: RecordTask[] };

const TASKS = Object.keys(T1_SCHEDULE_S) as RecordTask[];

/** One tick per pool refresh, from the start up to and including the last minute. */
export function recordingTicks(minutes: number): Tick[] {
  const step = T1_SCHEDULE_S.pools;
  const count = Math.floor((minutes * 60) / step) + 1;
  return Array.from({ length: count }, (_, index) => {
    const atS = index * step;
    return { atS, tasks: TASKS.filter((task) => atS % T1_SCHEDULE_S[task] === 0) };
  });
}
