// Starts and stops replay runs (MONITORING §14, DFD-7). A run plays one recording, with or
// without scenario steps, as a `SIM-` token that the normal pipeline monitors.
import {
  createReplayRun,
  parseScenario,
  type ReplayProviders,
  type ReplayRun,
  type Scenario,
} from '@degenguard/market-data';
import {
  replayRunJobSchema,
  startReplayJobSchema,
  stopReplayJobSchema,
} from '@degenguard/validation';

export type ReplayDeps = {
  replay: Pick<ReplayProviders, 'start' | 'stop' | 'runs'>;
  /** The text of `fixtures/scenarios/<name>.yaml`. */
  readScenario: (name: string) => Promise<string>;
  /** `base` as written in a scenario, turned into a folder on disk. */
  resolveBase: (base: string) => string;
  latestRecording: (mint: string) => Promise<string>;
  loadRecording: (
    directory: string,
  ) => Promise<{ mint: string; pools: string[]; responses: ReplayRun['responses'] }>;
  /** Analyzes the token so it has rows, scores and cached sources to monitor. */
  analyze: (simMint: string) => Promise<unknown>;
  /** Puts the token in tier 1. False when no replayed token with that mint exists. */
  setTier: (simMint: string) => Promise<boolean>;
  clearTier: (simMint: string) => Promise<boolean>;
  /** Removes what an earlier run of the same token left, so a new run starts clean. */
  purge: (simMint: string) => Promise<unknown>;
  now: () => number;
};

export type ReplayStarted = {
  simMint: string;
  /** True when scenario steps change the data; false for a recording played as it was. */
  simulated: boolean;
  scenario: string | null;
  speed: number;
};

export async function startReplay(deps: ReplayDeps, data: unknown): Promise<ReplayStarted> {
  const job = startReplayJobSchema.parse(data);

  let scenario: Scenario | null = null;
  let directory: string;
  if (job.scenario !== undefined) {
    scenario = parseScenario(await deps.readScenario(job.scenario));
    directory = deps.resolveBase(scenario.base);
  } else {
    directory = await deps.latestRecording(job.mint ?? '');
  }

  const recording = await deps.loadRecording(directory);
  const run = createReplayRun({
    ...recording,
    scenario,
    startedAt: deps.now(),
    realNow: deps.now,
    ...(job.speed !== undefined ? { speed: job.speed } : {}),
  });
  // A new run starts clean: rows an earlier run left would hide the events this one raises.
  await deps.purge(run.simMint);
  deps.replay.start(run);
  try {
    await deps.analyze(run.simMint);
    if (!(await deps.setTier(run.simMint))) {
      throw new Error(`analysis did not create ${run.simMint}`);
    }
  } catch (error) {
    // A run that could not start must not keep serving data.
    deps.replay.stop(run.simMint);
    throw error;
  }
  return {
    simMint: run.simMint,
    simulated: run.simulated,
    scenario: scenario?.name ?? null,
    speed: run.clock.speed,
  };
}

export async function stopReplay(deps: ReplayDeps, data: unknown): Promise<{ stopped: boolean }> {
  const { simMint } = stopReplayJobSchema.parse(data);
  deps.replay.stop(simMint);
  return { stopped: await deps.clearTier(simMint) };
}

/** What the worker reads and writes about a run's row, and who it watches for. */
export type RunDeps = ReplayDeps & {
  readRun: (runId: string) => Promise<{
    status: 'STARTING' | 'RUNNING' | 'STOPPED' | 'FAILED';
    scenario: string;
    speed: number;
    targetUserId: string | null;
    simMint: string | null;
  } | null>;
  markRunning: (
    runId: string,
    update: { mint: string; simMint: string; simulated: boolean },
  ) => Promise<unknown>;
  markFailed: (runId: string, error: string) => Promise<unknown>;
  markStopped: (runId: string) => Promise<unknown>;
  /** Puts the token on the target's watchlist with the default risk alert. */
  watch: (userId: string, simMint: string) => Promise<unknown>;
};

export type RunOutcome =
  | { status: 'skipped'; reason: 'unknown_run' | 'not_starting' | 'not_playing' }
  | { status: 'started'; simMint: string; simulated: boolean }
  | { status: 'failed'; error: string }
  | { status: 'stopped' };

/** Starts the run named by a `replay_runs` row. A failure is written to the row, not thrown. */
export async function startReplayRun(deps: RunDeps, data: unknown): Promise<RunOutcome> {
  const { runId } = replayRunJobSchema.parse(data);
  const run = await deps.readRun(runId);
  if (!run) return { status: 'skipped', reason: 'unknown_run' };
  if (run.status !== 'STARTING') return { status: 'skipped', reason: 'not_starting' };

  try {
    const started = await startReplay(deps, { scenario: run.scenario, speed: run.speed });
    const mint = deps.replay.runs().find((r) => r.simMint === started.simMint)?.mint ?? '';
    await deps.markRunning(runId, { mint, simMint: started.simMint, simulated: started.simulated });
    // Alerts go to the person who asked for the run.
    if (run.targetUserId) await deps.watch(run.targetUserId, started.simMint);
    return { status: 'started', simMint: started.simMint, simulated: started.simulated };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'the run could not start';
    await deps.markFailed(runId, message);
    return { status: 'failed', error: message };
  }
}

export async function stopReplayRun(deps: RunDeps, data: unknown): Promise<RunOutcome> {
  const { runId } = replayRunJobSchema.parse(data);
  const run = await deps.readRun(runId);
  if (!run) return { status: 'skipped', reason: 'unknown_run' };
  if (run.simMint) await stopReplay(deps, { simMint: run.simMint });
  await deps.markStopped(runId);
  return { status: 'stopped' };
}
