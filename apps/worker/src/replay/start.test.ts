import { fileURLToPath } from 'node:url';

import {
  collectObservations,
  createReplayProviders,
  latestRecording,
  loadRecording,
  type ReplayProviders,
} from '@degenguard/market-data';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startReplay, stopReplay, type ReplayDeps } from './start.js';

const MINT = '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx';
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const RECORDINGS = `${ROOT}fixtures/recordings`;
const START = Date.parse('2026-12-09T12:00:00Z');

afterEach(() => {
  vi.unstubAllGlobals();
});

async function setup(overrides: Partial<ReplayDeps> = {}) {
  const set: ReplayProviders = createReplayProviders(() => START);
  const directory = await latestRecording(RECORDINGS, MINT);
  const tiers = new Set<string>();
  const analyzed: string[] = [];
  const deps: ReplayDeps = {
    replay: set,
    readScenario: () =>
      Promise.resolve(
        [
          'name: liquidity-drain-demo',
          `base: ${directory.slice(ROOT.length).replaceAll('\\', '/')}`,
          'token_label: DEMO-SIM',
          'speed: 10',
          'steps:',
          '  - at: "00:06:00"',
          '    multiply: { liquidityUsd: 0.55 }',
        ].join('\n'),
      ),
    resolveBase: (base) => `${ROOT}${base}`,
    latestRecording: (mint) => latestRecording(RECORDINGS, mint),
    loadRecording,
    // The pipeline's first step: the same collection the analyze job does.
    analyze: async (simMint) => {
      analyzed.push(simMint);
      const result = await collectObservations(
        set.providers,
        { mint: simMint, positionSizeUsd: '1000', liquidityHistory: [] },
        () => new Date(set.now()),
      );
      if (result.outcome !== 'ok') throw new Error('analysis failed');
      return result;
    },
    setTier: (simMint) => {
      tiers.add(simMint);
      return Promise.resolve(true);
    },
    clearTier: (simMint) => Promise.resolve(tiers.delete(simMint)),
    now: () => START,
    ...overrides,
  };
  return { deps, set, tiers, analyzed };
}

describe('startReplay', () => {
  it('replays a recording as it was, with the network blocked, labelled not simulated', async () => {
    const blocked = vi.fn(() => {
      throw new Error('network used');
    });
    vi.stubGlobal('fetch', blocked);
    const { deps, set, tiers, analyzed } = await setup();

    const started = await startReplay(deps, { mint: MINT });

    expect(started).toEqual({
      simMint: `SIM-${MINT}`,
      simulated: false,
      scenario: null,
      speed: 1,
    });
    expect(analyzed).toEqual([`SIM-${MINT}`]);
    expect(tiers.has(`SIM-${MINT}`)).toBe(true);
    expect(set.runs()).toHaveLength(1);
    expect(blocked).not.toHaveBeenCalled();
  });

  it('starts a scenario at its own speed, as a simulation', async () => {
    const { deps } = await setup();
    expect(await startReplay(deps, { scenario: 'liquidity-drain-demo' })).toEqual({
      simMint: `SIM-${MINT}`,
      simulated: true,
      scenario: 'liquidity-drain-demo',
      speed: 10,
    });
  });

  it('lets the job override the speed', async () => {
    const { deps } = await setup();
    expect((await startReplay(deps, { scenario: 'liquidity-drain-demo', speed: 4 })).speed).toBe(4);
  });

  it('stops serving the run if it could not start, and says why', async () => {
    const { deps, set } = await setup({ analyze: () => Promise.reject(new Error('boom')) });
    await expect(startReplay(deps, { mint: MINT })).rejects.toThrow('boom');
    expect(set.runs()).toEqual([]);

    const noTier = await setup({ setTier: () => Promise.resolve(false) });
    await expect(startReplay(noTier.deps, { mint: MINT })).rejects.toThrow(/did not create/);
    expect(noTier.set.runs()).toEqual([]);
  });

  it('refuses a job that names both or neither, and a mint with no recording', async () => {
    const { deps } = await setup();
    await expect(startReplay(deps, {})).rejects.toThrow();
    await expect(startReplay(deps, { scenario: 'a', mint: MINT })).rejects.toThrow();
    await expect(
      startReplay(deps, { mint: 'So11111111111111111111111111111111111111112' }),
    ).rejects.toThrow();
  });
});

describe('stopReplay', () => {
  it('stops the run and clears its tier', async () => {
    const { deps, set, tiers } = await setup();
    await startReplay(deps, { mint: MINT });
    expect(await stopReplay(deps, { simMint: `SIM-${MINT}` })).toEqual({ stopped: true });
    expect(set.runs()).toEqual([]);
    expect(tiers.size).toBe(0);
    expect(await stopReplay(deps, { simMint: `SIM-${MINT}` })).toEqual({ stopped: false });
  });
});
