import { describe, expect, it } from 'vitest';

import { computeBudget, TIER_SCHEDULE } from './tiers.js';

const caps = { 1: 10, 2: 40, 3: 30 } as const;

describe('computeBudget', () => {
  it('counts pools/multi once per batch, not once per token', () => {
    const { lines } = computeBudget({ caps, poolsPerToken: 1, discoveryCallsPerDay: 0 });
    const pools = (tier: number) => lines.find((l) => l.tier === tier && l.kind === 'pools');
    expect(pools(1)?.callsPerDay).toBe(2880); // one call every 30 s
    expect(pools(2)?.callsPerDay).toBe(720); // 40 pools fit in one call
  });

  it('counts per-token calls for every token', () => {
    const { lines } = computeBudget({ caps, poolsPerToken: 1, discoveryCallsPerDay: 0 });
    expect(lines.find((l) => l.tier === 1 && l.kind === 'candles')?.callsPerDay).toBe(2880); // 10 × 288
    expect(lines.find((l) => l.tier === 2 && l.kind === 'candles')?.callsPerDay).toBe(1920); // 40 × 48
  });

  it('skips kinds a tier never schedules', () => {
    const { lines } = computeBudget({ caps, poolsPerToken: 1, discoveryCallsPerDay: 0 });
    expect(lines.some((l) => l.tier === 3 && l.kind === 'candles')).toBe(false);
    expect(lines.some((l) => l.tier === 2 && l.kind === 'trades')).toBe(false);
  });

  it('uses an overridden interval and more than 50 tokens per batch', () => {
    const { lines } = computeBudget({
      caps: { 1: 120, 2: 0, 3: 0 },
      schedule: { 1: { pools: 60 } },
      poolsPerToken: 1,
      discoveryCallsPerDay: 0,
    });
    expect(lines.find((l) => l.kind === 'pools')?.callsPerDay).toBe(1440 * 3);
  });

  it('batches the pools of every token, not just the tokens', () => {
    const { lines } = computeBudget({ caps, poolsPerToken: 2.5, discoveryCallsPerDay: 0 });
    const pools = (tier: number) => lines.find((l) => l.tier === tier && l.kind === 'pools');
    expect(pools(1)?.callsPerDay).toBe(2880); // 25 pools: one call
    expect(pools(2)?.callsPerDay).toBe(1440); // 100 pools: two calls
    expect(pools(3)?.callsPerDay).toBe(288); // 75 pools: two calls
  });

  it('adds discovery and costs nothing for an empty tier', () => {
    const empty = computeBudget({
      caps: { 1: 0, 2: 0, 3: 0 },
      poolsPerToken: 1,
      discoveryCallsPerDay: 1030,
    });
    expect(empty.monitoring).toBe(0);
    expect(empty.total).toBe(1030);
  });

  it('keeps pool intervals in step with the settings defaults', () => {
    expect(TIER_SCHEDULE[1].pools).toBe(30);
    expect(TIER_SCHEDULE[2].pools).toBe(120);
    expect(TIER_SCHEDULE[3].pools).toBe(600);
  });
});
