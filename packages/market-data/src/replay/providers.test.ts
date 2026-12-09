import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { collectObservations } from '../observe/collect.js';
import { parseScenario } from './scenario.js';
import {
  createReplayProviders,
  createReplayRun,
  latestRecording,
  loadRecording,
  simMint,
} from './providers.js';

const MINT = '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx';
const RECORDINGS = fileURLToPath(new URL('../../../../fixtures/recordings', import.meta.url));
const START = Date.parse('2026-12-09T12:00:00Z');

const recording = await loadRecording(await latestRecording(RECORDINGS, MINT));

function setup(options: { scenario?: string; elapsedMs?: () => number } = {}) {
  const real = { now: START };
  const scenario = options.scenario ? parseScenario(`name: t\nbase: b\n${options.scenario}`) : null;
  const set = createReplayProviders(() => real.now);
  const run = createReplayRun({
    ...recording,
    scenario,
    startedAt: START,
    realNow: () => real.now,
  });
  set.start(run);
  const collect = (mint = simMint(MINT)) =>
    collectObservations(
      set.providers,
      { mint, positionSizeUsd: '1000', liquidityHistory: [] },
      () => new Date(set.now()),
    );
  return { set, run, real, collect };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('replay providers', () => {
  it('analyzes a recorded token with the network blocked', async () => {
    const blocked = vi.fn(() => {
      throw new Error('network used');
    });
    vi.stubGlobal('fetch', blocked);
    const result = await setup().collect();
    expect(result.outcome).toBe('ok');
    expect(blocked).not.toHaveBeenCalled();
  });

  it('gives the token and its pools a SIM- identity', async () => {
    const result = await setup().collect();
    if (result.outcome !== 'ok') throw new Error('expected ok');
    expect(result.set.mint).toBe(`SIM-${MINT}`);
    expect(result.set.primaryPool.address.startsWith('SIM-')).toBe(true);
    expect(result.sources.pools.data.every((p) => p.attributes.address.startsWith('SIM-'))).toBe(
      true,
    );
  });

  it('marks what it analyzes as simulated, even a plain recording', async () => {
    const result = await setup().collect();
    if (result.outcome !== 'ok') throw new Error('expected ok');
    expect(result.set.isSimulated).toBe(true);
  });

  it('does not know the real mint or any other token', async () => {
    const { collect } = setup();
    expect((await collect(MINT)).outcome).toBe('not_supported');
    expect((await collect('SIM-unknown')).outcome).toBe('not_supported');
  });

  it('moves the recording so it looks fresh at the start of the run', async () => {
    const result = await setup().collect();
    if (result.outcome !== 'ok') throw new Error('expected ok');
    const observed = Date.parse(result.set.priceUsd.observedAt ?? '');
    // Recorded on the 9th at 02:04, replayed as if at 12:00: seconds old, not hours.
    expect(Math.abs(observed - START)).toBeLessThan(60_000);
    const last = result.set.candles5m.value?.at(-1);
    expect(Math.abs(Date.parse(last?.ts ?? '') - START)).toBeLessThan(15 * 60_000);
  });

  it('shows later data as the clock moves on, the way a scheduled refresh asks for it', async () => {
    const { set, real } = setup();
    const addresses = recording.pools.map((id) => simMint(id));
    const at = async (minutes: number) => {
      real.now = START + minutes * 60_000;
      const result = await set.providers.coinGecko.poolsMulti(addresses);
      if (!result.ok) throw new Error('expected ok');
      return result;
    };
    const first = await at(0);
    const last = await at(25);
    expect(last.observedAt.getTime()).toBeGreaterThan(first.observedAt.getTime());
    expect(JSON.stringify(last.data)).not.toBe(JSON.stringify(first.data));
  });

  it('answers a pool batch in any order, and only with the pools asked for', async () => {
    const { set } = setup();
    const reversed = [...recording.pools]
      .reverse()
      .slice(0, 3)
      .map((id) => simMint(id));
    const result = await set.providers.coinGecko.poolsMulti(reversed);
    if (!result.ok) throw new Error('expected ok');
    expect(result.data.data.map((pool) => pool.attributes.address).sort()).toEqual(
      [...reversed].sort(),
    );
  });

  it('does not answer pools the recording never polled together', async () => {
    const { set } = setup();
    const result = await set.providers.coinGecko.poolsMulti([simMint(MINT)]);
    expect(result.ok).toBe(false);
  });

  it('fails a provider while the scenario says so, then recovers', async () => {
    const steps = `steps:
  - at: "00:01:00"
    fail: [coingecko]
  - at: "00:03:00"
    recover: [coingecko]
`;
    const { real, collect } = setup({ scenario: steps });
    expect((await collect()).outcome).toBe('ok');
    real.now = START + 2 * 60_000;
    expect((await collect()).outcome).toBe('unavailable');
    real.now = START + 4 * 60_000;
    expect((await collect()).outcome).toBe('ok');
  });

  it('tells the bot side when the scenario has Telegram down', () => {
    const steps = `steps:
  - at: "00:01:00"
    fail: [telegram]
  - at: "00:02:00"
    recover: [telegram]
`;
    const { set, real } = setup({ scenario: steps });
    expect(set.telegramDown()).toBe(false);
    real.now = START + 90_000;
    expect(set.telegramDown()).toBe(true);
    real.now = START + 150_000;
    expect(set.telegramDown()).toBe(false);
  });

  it('plays faster by the speed of the scenario', () => {
    const slow = setup({ scenario: 'speed: 1\n' });
    const fast = setup({ scenario: 'speed: 10\n' });
    slow.real.now = START + 120_000;
    fast.real.now = START + 120_000;
    expect(slow.run.clock.elapsedMs()).toBe(120_000);
    expect(fast.run.clock.elapsedMs()).toBe(1_200_000);
  });

  it('applies scenario steps when their time comes, and not before', async () => {
    const steps = `steps:\n  - at: "00:06:00"\n    multiply: { liquidityUsd: 0.5 }\n`;
    const before = setup({ scenario: steps });
    const plain = await setup().collect();
    const early = await before.collect();
    const after = setup({ scenario: steps });
    after.real.now = START + 7 * 60_000;
    const late = await after.collect();
    const plainAtSeven = setup();
    plainAtSeven.real.now = START + 7 * 60_000;
    const unchanged = await plainAtSeven.collect();
    if (plain.outcome !== 'ok' || early.outcome !== 'ok') throw new Error('expected ok');
    if (late.outcome !== 'ok' || unchanged.outcome !== 'ok') throw new Error('expected ok');
    expect(early.set.liquidityUsd.value).toBe(plain.set.liquidityUsd.value);
    const ratio = Number(late.set.liquidityUsd.value) / Number(unchanged.set.liquidityUsd.value);
    expect(ratio).toBeCloseTo(0.5, 2);
  });

  it('labels the token with the scenario label', async () => {
    const result = await setup({ scenario: 'token_label: DEMO-SIM\n' }).collect();
    if (result.outcome !== 'ok') throw new Error('expected ok');
    expect(result.set.token.symbol).toBe('DEMO-SIM');
  });

  it('marks a run simulated only when it has steps', () => {
    expect(setup().run.simulated).toBe(false);
    expect(setup({ scenario: 'speed: 2\n' }).run.simulated).toBe(false);
    const steps = `steps:\n  - at: "00:00:10"\n    set: { priceChangeH1: -5 }\n`;
    expect(setup({ scenario: steps }).run.simulated).toBe(true);
  });

  it('stops serving a run that was stopped', async () => {
    const { set, collect } = setup();
    set.stop(simMint(MINT));
    expect((await collect()).outcome).toBe('not_supported');
  });

  it('serves exit quotes and on-chain security from the recording', async () => {
    const result = await setup().collect();
    if (result.outcome !== 'ok') throw new Error('expected ok');
    expect(result.sources.mintSecurity).not.toBeNull();
    expect(result.sources.exit.estimate).not.toBeNull();
  });
});
