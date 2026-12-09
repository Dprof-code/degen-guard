// The clock a replay runs on. It starts at the real time the run began and then moves
// `speed` times faster than real time, so a 30-minute recording can be shown in 3 minutes.
export type ReplayClock = {
  speed: number;
  /** Replay time in epoch milliseconds. */
  now: () => number;
  /** How much of the recording has played, in recording milliseconds. */
  elapsedMs: () => number;
};

export function createReplayClock(options: {
  /** Real time the run started, in epoch milliseconds. */
  startedAt: number;
  speed: number;
  realNow: () => number;
}): ReplayClock {
  const { startedAt, speed, realNow } = options;
  if (!Number.isFinite(speed) || speed <= 0) throw new Error('replay speed must be above zero');
  const elapsedMs = () => Math.max(0, (realNow() - startedAt) * speed);
  return { speed, elapsedMs, now: () => startedAt + elapsedMs() };
}
