import type { ReplayRunView, ScenarioInfo } from '@degenguard/validation';

export type PurgeOutcome =
  | { ok: true; tokens: number }
  | { ok: false; reason: 'not_found' | 'still_running' | 'nothing_to_purge' };

/** What the replay admin routes need. Reads and writes the run table and queues the worker's jobs. */
export type ReplayStore = {
  /** The scenario files, with what the console shows about each. */
  scenarios: () => Promise<ScenarioInfo[]>;
  runs: () => Promise<ReplayRunView[]>;
  run: (runId: string) => Promise<ReplayRunView | null>;
  /** The run that is starting or playing, if any. Only one runs at a time. */
  active: () => Promise<ReplayRunView | null>;
  userExists: (userId: string) => Promise<boolean>;
  create: (input: {
    scenario: string;
    speed: number;
    simulated: boolean;
    targetUserId: string;
    startedById: string;
  }) => Promise<ReplayRunView>;
  enqueueStart: (runId: string) => Promise<unknown>;
  enqueueStop: (runId: string) => Promise<unknown>;
  purge: (runId: string) => Promise<PurgeOutcome>;
  /** An admin action, for the audit log. */
  audit: (entry: { actorId: string; action: string; runId: string }) => Promise<void>;
};
