import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  createReplayRunRow,
  listReplayRuns,
  purgeReplayData,
  readReplayRun,
  type PrismaClient,
  type ReplayRunRow,
} from '@degenguard/database';
import { parseScenario } from '@degenguard/market-data';
import { REPLAY_JOBS } from '@degenguard/shared';
import type { ReplayRunView, ScenarioInfo } from '@degenguard/validation';
import type { Queue } from 'bullmq';

import type { ReplayStore } from './store.js';

const view = (run: ReplayRunRow): ReplayRunView => ({
  id: run.id,
  scenario: run.scenario,
  status: run.status,
  speed: run.speed,
  simulated: run.simulated,
  mint: run.mint,
  simMint: run.simMint,
  targetUserId: run.targetUserId,
  error: run.error,
  startedAt: run.startedAt.toISOString(),
  stoppedAt: run.stoppedAt?.toISOString() ?? null,
  purgedAt: run.purgedAt?.toISOString() ?? null,
});

const jobOptions = { attempts: 1, removeOnComplete: true, removeOnFail: 100 };

/** Scenario files come from `fixtures/scenarios`; runs live in `replay_runs`; the worker plays them. */
export function prismaReplayStore(
  prisma: PrismaClient,
  options: { scenariosDir: string; queue: Pick<Queue, 'add'>; now?: () => Date },
): ReplayStore {
  const now = options.now ?? (() => new Date());
  return {
    scenarios: async () => {
      const files = (await readdir(options.scenariosDir).catch(() => [])).filter((f) =>
        f.endsWith('.yaml'),
      );
      const found: ScenarioInfo[] = [];
      for (const file of files.sort()) {
        try {
          const scenario = parseScenario(await readFile(join(options.scenariosDir, file), 'utf8'));
          // The file name is the id in URLs, so a file that disagrees is not offered.
          if (scenario.name !== file.replace(/\.yaml$/, '')) continue;
          found.push({
            name: scenario.name,
            description: scenario.description,
            tokenLabel: scenario.tokenLabel,
            speed: scenario.speed,
            steps: scenario.steps.length,
          });
        } catch {
          // A broken file is left out of the list rather than breaking the console.
        }
      }
      return found;
    },
    runs: async () => (await listReplayRuns(prisma)).map(view),
    run: async (runId) => {
      const run = await readReplayRun(prisma, runId);
      return run ? view(run) : null;
    },
    active: async () => {
      const run = await prisma.replayRun.findFirst({
        where: { status: { in: ['STARTING', 'RUNNING'] } },
      });
      return run ? view(run) : null;
    },
    userExists: async (userId) => (await prisma.user.count({ where: { id: userId } })) > 0,
    create: async (input) => view(await createReplayRunRow(prisma, input)),
    enqueueStart: (runId) =>
      options.queue.add(
        REPLAY_JOBS.start,
        { runId },
        { ...jobOptions, jobId: `start-replay-${runId}` },
      ),
    enqueueStop: (runId) =>
      options.queue.add(
        REPLAY_JOBS.stop,
        { runId },
        { ...jobOptions, jobId: `stop-replay-${runId}-${String(now().getTime())}` },
      ),
    purge: (runId) => purgeReplayData(prisma, runId, now()),
    audit: async ({ actorId, action, runId }) => {
      await prisma.auditEvent.create({
        data: { actorUserId: actorId, action, targetType: 'replay_run', targetId: runId },
      });
    },
  };
}
