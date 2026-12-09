// Starts and stops replay runs (MONITORING §14, DFD-7). A run plays one recording, with or
// without scenario steps, as a `SIM-` token that the normal pipeline monitors.
import {
  createReplayRun,
  parseScenario,
  type ReplayProviders,
  type ReplayRun,
  type Scenario,
} from '@degenguard/market-data';
import { startReplayJobSchema, stopReplayJobSchema } from '@degenguard/validation';

export type ReplayDeps = {
  replay: Pick<ReplayProviders, 'start' | 'stop'>;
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
