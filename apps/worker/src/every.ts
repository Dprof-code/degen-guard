/** Runs a task now and then on every interval. Returns a stop function. */
export function runEvery(
  intervalMs: number,
  task: () => Promise<unknown>,
  onError: (error: unknown) => void,
) {
  const run = () => {
    task().catch(onError);
  };
  run();
  const timer = setInterval(run, intervalMs);

  return () => {
    clearInterval(timer);
  };
}
