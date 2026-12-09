import { fileURLToPath } from 'node:url';

import {
  collectObservations,
  createReplayProviders,
  latestRecording,
  loadRecording,
  type ReplayProviders,
} from '@degenguard/market-data';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  startReplay,
  startReplayRun,
  stopReplay,
  stopReplayRun,
  type ReplayDeps,
  type RunDeps,
} from './start.js';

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
  const purged: string[] = [];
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
    purge: (simMint) => {
      purged.push(simMint);
      return Promise.resolve(1);
    },
    now: () => START,
    ...overrides,
  };
  return { deps, set, tiers, analyzed, purged };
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

describe('runs from replay_runs rows', () => {
  type Row = Awaited<ReturnType<RunDeps['readRun']>>;

  async function runSetup(row: Row, overrides: Partial<RunDeps> = {}) {
    const base = await setup();
    const calls = {
      running: [] as { runId: string; simMint: string; simulated: boolean }[],
      failed: [] as { runId: string; error: string }[],
      stopped: [] as string[],
      watched: [] as { userId: string; simMint: string }[],
    };
    const deps: RunDeps = {
      ...base.deps,
      readRun: () => Promise.resolve(row),
      markRunning: (runId, update) => {
        calls.running.push({ runId, simMint: update.simMint, simulated: update.simulated });
        return Promise.resolve();
      },
      markFailed: (runId, error) => {
        calls.failed.push({ runId, error });
        return Promise.resolve();
      },
      markStopped: (runId) => {
        calls.stopped.push(runId);
        return Promise.resolve();
      },
      watch: (userId, simMint) => {
        calls.watched.push({ userId, simMint });
        return Promise.resolve();
      },
      ...overrides,
    };
    return { ...base, deps, calls };
  }

  const RUN_ID = '01a25aed-f553-7261-8f26-c59e794726a7';
  const row = (over: Partial<NonNullable<Row>> = {}): Row => ({
    status: 'STARTING',
    scenario: 'liquidity-drain-demo',
    speed: 10,
    targetUserId: 'user-1',
    simMint: null,
    ...over,
  });

  it('starts the scenario, marks the row running and watches the token for the target', async () => {
    const { deps, calls, purged } = await runSetup(row());
    expect(await startReplayRun(deps, { runId: RUN_ID })).toEqual({
      status: 'started',
      simMint: `SIM-${MINT}`,
      simulated: true,
    });
    expect(purged).toEqual([`SIM-${MINT}`]);
    expect(calls.running).toEqual([{ runId: RUN_ID, simMint: `SIM-${MINT}`, simulated: true }]);
    expect(calls.watched).toEqual([{ userId: 'user-1', simMint: `SIM-${MINT}` }]);
  });

  it('writes a failure to the row instead of throwing, and stops serving the run', async () => {
    const { deps, calls, set } = await runSetup(row(), {
      analyze: () => Promise.reject(new Error('boom')),
    });
    expect(await startReplayRun(deps, { runId: RUN_ID })).toEqual({
      status: 'failed',
      error: 'boom',
    });
    expect(calls.failed).toEqual([{ runId: RUN_ID, error: 'boom' }]);
    expect(calls.running).toEqual([]);
    expect(set.runs()).toEqual([]);
  });

  it('fails a run with a scenario that does not exist, with the reason', async () => {
    const { deps, calls } = await runSetup(row(), {
      readScenario: () => Promise.reject(new Error('no such scenario')),
    });
    expect((await startReplayRun(deps, { runId: RUN_ID })).status).toBe('failed');
    expect(calls.failed[0]?.error).toBe('no such scenario');
  });

  it('does nothing for an unknown run or one that is not starting', async () => {
    const unknown = await runSetup(null);
    expect(await startReplayRun(unknown.deps, { runId: RUN_ID })).toEqual({
      status: 'skipped',
      reason: 'unknown_run',
    });
    const done = await runSetup(row({ status: 'RUNNING' }));
    expect(await startReplayRun(done.deps, { runId: RUN_ID })).toEqual({
      status: 'skipped',
      reason: 'not_starting',
    });
    expect(done.analyzed).toEqual([]);
  });

  it('skips watching when the run has no target', async () => {
    const { deps, calls } = await runSetup(row({ targetUserId: null }));
    await startReplayRun(deps, { runId: RUN_ID });
    expect(calls.watched).toEqual([]);
  });

  it('stops a run: stops serving, clears the tier and marks the row', async () => {
    const { deps, calls, set, tiers } = await runSetup(row());
    await startReplayRun(deps, { runId: RUN_ID });
    deps.readRun = () => Promise.resolve(row({ status: 'RUNNING', simMint: `SIM-${MINT}` }));
    expect(await stopReplayRun(deps, { runId: RUN_ID })).toEqual({ status: 'stopped' });
    expect(set.runs()).toEqual([]);
    expect(tiers.size).toBe(0);
    expect(calls.stopped).toEqual([RUN_ID]);
  });
});
