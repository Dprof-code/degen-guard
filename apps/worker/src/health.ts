import { HEARTBEAT_STALE_S, heartbeatAgeSeconds } from '@degenguard/shared';

/** Unhealthy when the heartbeat is missing or older than 60 s (TDD §3.4). */
export function isHeartbeatFresh(stored: string | null, now: Date): boolean {
  const age = heartbeatAgeSeconds(stored, now);
  return age !== null && age <= HEARTBEAT_STALE_S;
}
