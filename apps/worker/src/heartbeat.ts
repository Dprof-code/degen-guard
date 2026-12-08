import { HEARTBEAT_INTERVAL_MS, HEARTBEAT_KEY } from '@degenguard/shared';

type HeartbeatStore = { set: (key: string, value: string) => Promise<unknown> };

/** Writes the current time now and on every interval. Returns a stop function. */
export function startHeartbeat(store: HeartbeatStore, onError: (error: unknown) => void) {
  const beat = () => {
    store.set(HEARTBEAT_KEY, new Date().toISOString()).catch(onError);
  };
  beat();
  const timer = setInterval(beat, HEARTBEAT_INTERVAL_MS);

  return () => {
    clearInterval(timer);
  };
}
