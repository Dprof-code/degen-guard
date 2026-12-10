// Replay runs (TDD §9.8, FR-ADMIN-03, FR-ADMIN-06): who started which scenario, how it is
// going, and the purge of what it made.
import type { PrismaClient, ReplayRun } from './generated/prisma/client.js';

export type ReplayRunRow = ReplayRun;

export async function createReplayRunRow(
  prisma: PrismaClient,
  data: {
    scenario: string;
    speed: number;
    simulated: boolean;
    targetUserId: string;
    startedById: string;
  },
) {
  return prisma.replayRun.create({ data });
}

export const readReplayRun = (prisma: PrismaClient, id: string) =>
  prisma.replayRun.findUnique({ where: { id } });

export const listReplayRuns = (prisma: PrismaClient, limit = 50) =>
  prisma.replayRun.findMany({ orderBy: { startedAt: 'desc' }, take: limit });

/** The run that is playing now or starting, if any. Only one runs at a time. */
export const readActiveReplayRun = (prisma: PrismaClient) =>
  prisma.replayRun.findFirst({ where: { status: { in: ['STARTING', 'RUNNING'] } } });

export async function markReplayRunning(
  prisma: PrismaClient,
  id: string,
  update: { mint: string; simMint: string; simulated: boolean },
) {
  await prisma.replayRun.update({
    where: { id },
    data: { ...update, status: 'RUNNING', error: null },
  });
}

export async function markReplayFailed(prisma: PrismaClient, id: string, error: string, now: Date) {
  await prisma.replayRun.update({
    where: { id },
    data: { status: 'FAILED', error: error.slice(0, 500), stoppedAt: now },
  });
}

/**
 * A run lives in the worker's memory, so a restarted worker has lost it. Marks any run still
 * shown as starting or running as failed, with a plain reason, so the console is honest and a
 * new run can start. Returns how many it closed.
 */
export async function failInterruptedReplays(prisma: PrismaClient, now: Date) {
  const { count } = await prisma.replayRun.updateMany({
    where: { status: { in: ['STARTING', 'RUNNING'] } },
    data: {
      status: 'FAILED',
      error: 'The worker restarted, so this replay stopped. Start it again.',
      stoppedAt: now,
    },
  });
  return count;
}

/** True when the run was running and is now stopped. */
export async function markReplayStopped(prisma: PrismaClient, id: string, now: Date) {
  const { count } = await prisma.replayRun.updateMany({
    where: { id, status: { in: ['STARTING', 'RUNNING'] } },
    data: { status: 'STOPPED', stoppedAt: now },
  });
  return count > 0;
}

/** Deletes a replayed token and everything under it. Real tokens are never touched. */
export async function purgeSimulatedToken(prisma: PrismaClient, simMint: string) {
  const { count } = await prisma.token.deleteMany({ where: { mint: simMint, isSimulated: true } });
  return count;
}

export type PurgeResult =
  | { ok: true; tokens: number }
  | { ok: false; reason: 'not_found' | 'still_running' | 'nothing_to_purge' };

/**
 * Deletes what a run made: its `SIM-` token and, through it, every snapshot, score, risk and
 * alert row. Only rows flagged simulated are ever touched, and never while a run is playing.
 */
export async function purgeReplayData(
  prisma: PrismaClient,
  id: string,
  now: Date,
): Promise<PurgeResult> {
  const run = await prisma.replayRun.findUnique({ where: { id } });
  if (!run) return { ok: false, reason: 'not_found' };
  if (!run.simMint) return { ok: false, reason: 'nothing_to_purge' };

  const playing = await prisma.replayRun.count({
    where: { simMint: run.simMint, status: { in: ['STARTING', 'RUNNING'] } },
  });
  if (playing > 0) return { ok: false, reason: 'still_running' };

  const count = await purgeSimulatedToken(prisma, run.simMint);
  await prisma.replayRun.updateMany({
    where: { simMint: run.simMint },
    data: { purgedAt: now },
  });
  return count > 0 ? { ok: true, tokens: count } : { ok: false, reason: 'nothing_to_purge' };
}
