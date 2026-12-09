import { DISCOVERY } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { lifecycleStep, screenCandidate } from './screen.js';

const NOW = new Date('2026-12-09T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const good = {
  liquidityUsd: DISCOVERY.minLiquidityUsd,
  volume24hUsd: DISCOVERY.minVolume24hUsd,
  poolCreatedAt: hoursAgo(DISCOVERY.minPoolAgeHours),
};

describe('screenCandidate', () => {
  it('qualifies a token exactly on every limit', () => {
    expect(screenCandidate(good, NOW)).toEqual({ qualified: true, reasons: [] });
  });

  it('rejects just below each limit, with its reason', () => {
    expect(screenCandidate({ ...good, liquidityUsd: 19_999.99 }, NOW).reasons).toEqual([
      'LIQUIDITY_BELOW_MIN',
    ]);
    expect(screenCandidate({ ...good, volume24hUsd: 24_999.99 }, NOW).reasons).toEqual([
      'VOLUME_BELOW_MIN',
    ]);
    expect(
      screenCandidate({ ...good, poolCreatedAt: new Date(hoursAgo(1).getTime() + 1) }, NOW).reasons,
    ).toEqual(['POOL_TOO_NEW']);
  });

  it('lists every reason that applies', () => {
    const result = screenCandidate(
      { liquidityUsd: 10, volume24hUsd: 10, poolCreatedAt: hoursAgo(0.1), honeypot: true },
      NOW,
    );
    expect(result.qualified).toBe(false);
    expect(result.reasons).toEqual([
      'LIQUIDITY_BELOW_MIN',
      'VOLUME_BELOW_MIN',
      'POOL_TOO_NEW',
      'HONEYPOT',
    ]);
  });

  it('never treats a missing figure as zero or as a pass', () => {
    const result = screenCandidate(
      { liquidityUsd: null, volume24hUsd: null, poolCreatedAt: null },
      NOW,
    );
    expect(result).toEqual({
      qualified: false,
      reasons: ['LIQUIDITY_UNKNOWN', 'VOLUME_UNKNOWN', 'POOL_AGE_UNKNOWN'],
    });
  });

  it('does not reject on an unknown honeypot answer', () => {
    expect(screenCandidate({ ...good, honeypot: null }, NOW).qualified).toBe(true);
    expect(screenCandidate({ ...good, honeypot: false }, NOW).qualified).toBe(true);
  });
});

describe('lifecycleStep', () => {
  const base = { state: 'PUBLISHED', stateChangedAt: hoursAgo(10), failingSince: null } as const;

  it('does nothing while a candidate passes', () => {
    expect(lifecycleStep({ ...base, passing: true }, NOW)).toEqual({ action: 'none' });
  });

  it('starts counting when it first fails', () => {
    expect(lifecycleStep({ ...base, passing: false }, NOW)).toEqual({
      action: 'failing',
      since: NOW,
    });
  });

  it('expires after six hours of failing, not before', () => {
    const at = (h: number) =>
      lifecycleStep({ ...base, passing: false, failingSince: hoursAgo(h) }, NOW);
    expect(at(5.99)).toEqual({ action: 'none' });
    expect(at(6)).toEqual({ action: 'expire' });
  });

  it('forgets the count when it passes again', () => {
    expect(lifecycleStep({ ...base, passing: true, failingSince: hoursAgo(3) }, NOW)).toEqual({
      action: 'recovered',
    });
  });

  it('expires a rejected candidate six hours after its rejection', () => {
    const rejected = (h: number) =>
      lifecycleStep(
        { state: 'REJECTED', stateChangedAt: hoursAgo(h), failingSince: null, passing: false },
        NOW,
      );
    expect(rejected(5)).toEqual({ action: 'none' });
    expect(rejected(6)).toEqual({ action: 'expire' });
  });

  it('leaves an expired candidate alone', () => {
    expect(
      lifecycleStep({ ...base, state: 'EXPIRED', passing: false, failingSince: hoursAgo(20) }, NOW),
    ).toEqual({ action: 'none' });
  });
});
