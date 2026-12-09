// An in-memory ReplayStore for tests: no database, no queue.
import type { ReplayRunView, ScenarioInfo } from '@degenguard/validation';

import type { PurgeOutcome, ReplayStore } from './store.js';

export const DRAIN: ScenarioInfo = {
  name: 'liquidity-drain-demo',
  description: 'Liquidity falls.',
  tokenLabel: 'DRAIN-SIM',
  speed: 10,
  steps: 1,
};

export function memoryReplayStore(scenarios: ScenarioInfo[] = [DRAIN]) {
  const runs: ReplayRunView[] = [];
  const users = new Set<string>();
  const queued: { job: 'start' | 'stop'; runId: string }[] = [];
  const audited: { actorId: string; action: string; runId: string }[] = [];
  let purge: PurgeOutcome = { ok: true, tokens: 1 };
  let counter = 0;

  const store: ReplayStore = {
    scenarios: () => Promise.resolve(scenarios),
    runs: () => Promise.resolve([...runs].reverse()),
    run: (runId) => Promise.resolve(runs.find((r) => r.id === runId) ?? null),
    active: () =>
      Promise.resolve(runs.find((r) => r.status === 'STARTING' || r.status === 'RUNNING') ?? null),
    userExists: (userId) => Promise.resolve(users.has(userId)),
    create: (input) => {
      counter += 1;
      const run: ReplayRunView = {
        id: `01a25aed-f553-7261-8f26-${String(counter).padStart(12, '0')}`,
        scenario: input.scenario,
        status: 'STARTING',
        speed: input.speed,
        simulated: input.simulated,
        mint: null,
        simMint: null,
        targetUserId: input.targetUserId,
        error: null,
        startedAt: '2026-12-09T12:00:00.000Z',
        stoppedAt: null,
        purgedAt: null,
      };
      runs.push(run);
      return Promise.resolve(run);
    },
    enqueueStart: (runId) => Promise.resolve(queued.push({ job: 'start', runId })),
    enqueueStop: (runId) => Promise.resolve(queued.push({ job: 'stop', runId })),
    purge: () => Promise.resolve(purge),
    audit: (entry) => Promise.resolve(void audited.push(entry)),
  };

  return {
    store,
    runs,
    queued,
    audited,
    knowUser: (userId: string) => users.add(userId),
    setPurge: (outcome: PurgeOutcome) => {
      purge = outcome;
    },
  };
}
