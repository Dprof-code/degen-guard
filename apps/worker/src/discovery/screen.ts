import { DISCOVERY, type ScreenReason } from '@degenguard/shared';

export type ScreenInput = {
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  poolCreatedAt: Date | null;
  /** Not in sweep data; known only once the token has been analyzed. */
  honeypot?: boolean | null;
};

export type ScreenResult = { qualified: boolean; reasons: ScreenReason[] };

const HOUR_MS = 3_600_000;

/**
 * The eligibility screen (FR-DISC-02). A figure the provider left out is a reason of its own:
 * missing is never treated as zero, and never as a pass.
 */
export function screenCandidate(input: ScreenInput, now: Date): ScreenResult {
  const reasons: ScreenReason[] = [];

  if (input.liquidityUsd === null) reasons.push('LIQUIDITY_UNKNOWN');
  else if (input.liquidityUsd < DISCOVERY.minLiquidityUsd) reasons.push('LIQUIDITY_BELOW_MIN');

  if (input.volume24hUsd === null) reasons.push('VOLUME_UNKNOWN');
  else if (input.volume24hUsd < DISCOVERY.minVolume24hUsd) reasons.push('VOLUME_BELOW_MIN');

  if (input.poolCreatedAt === null) reasons.push('POOL_AGE_UNKNOWN');
  else if (now.getTime() - input.poolCreatedAt.getTime() < DISCOVERY.minPoolAgeHours * HOUR_MS) {
    reasons.push('POOL_TOO_NEW');
  }

  if (input.honeypot === true) reasons.push('HONEYPOT');

  return { qualified: reasons.length === 0, reasons };
}

export type LifecycleInput = {
  state: 'DISCOVERED' | 'REJECTED' | 'QUALIFIED' | 'ANALYZED' | 'PUBLISHED' | 'EXPIRED';
  stateChangedAt: Date;
  failingSince: Date | null;
  /** Whether the latest figures pass the screen. */
  passing: boolean;
};

export type LifecycleAction =
  | { action: 'none' }
  /** Start, or keep, counting the six hours. */
  | { action: 'failing'; since: Date }
  | { action: 'recovered' }
  | { action: 'expire' };

/**
 * Expiry (FR-DISC-04): a candidate that fails the filters for six hours expires. A rejected one
 * already fails, so its six hours run from the rejection.
 */
export function lifecycleStep(candidate: LifecycleInput, now: Date): LifecycleAction {
  if (candidate.state === 'EXPIRED') return { action: 'none' };
  const limit = DISCOVERY.expireAfterHours * HOUR_MS;

  if (candidate.state === 'REJECTED') {
    return now.getTime() - candidate.stateChangedAt.getTime() >= limit
      ? { action: 'expire' }
      : { action: 'none' };
  }
  if (candidate.passing) {
    return candidate.failingSince ? { action: 'recovered' } : { action: 'none' };
  }
  if (!candidate.failingSince) return { action: 'failing', since: now };
  return now.getTime() - candidate.failingSince.getTime() >= limit
    ? { action: 'expire' }
    : { action: 'none' };
}
