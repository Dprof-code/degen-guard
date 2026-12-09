// User alert state, the events they create and their lifecycle (MONITORING §8 to §10).
import type { AlertMode, AlertType, Severity } from '@degenguard/shared';

import { alertDedupKey } from './risk.js';
import { Prisma, type PrismaClient } from './generated/prisma/client.js';

const json = (value: unknown) => value as Prisma.InputJsonValue;

export type EvaluableAlert = {
  id: string;
  userId: string;
  type: AlertType;
  params: unknown;
  mode: AlertMode;
  cooldownMinutes: number;
  armed: boolean;
  epoch: number;
  clearStreak: number;
  lastFiredAt: Date | null;
};

/** The token's alerts that the evaluator handles: active, and not the risk event subscriptions. */
export async function readEvaluableAlerts(
  prisma: PrismaClient,
  tokenId: string,
): Promise<EvaluableAlert[]> {
  const rows = await prisma.alert.findMany({
    where: { tokenId, status: 'ACTIVE', type: { not: 'SAFETY_RISK' } },
    select: {
      id: true,
      userId: true,
      type: true,
      params: true,
      mode: true,
      cooldownMinutes: true,
      armed: true,
      epoch: true,
      clearStreak: true,
      lastFiredAt: true,
    },
  });
  return rows;
}

export type AlertEvaluationSave = {
  alertId: string;
  tokenId: string;
  userId: string;
  mode: AlertMode;
  next: { armed: boolean; epoch: number; clearStreak: number };
  /** Null when the evaluation could not tell: only the time is stored. */
  conditionValue: string | null;
  skipped: boolean;
  fire: null | {
    severity: Severity;
    title: string;
    plainSummary: string;
    suggestedAction: string;
    evidence: Record<string, unknown>;
    sourceObservedAt: Date | null;
    isSimulated: boolean;
  };
  resolve: boolean;
  now: Date;
};

export type AlertEvaluationResult = {
  eventId: string | null;
  resolved: number;
  /** The events this call closed, so a resolution message can follow. */
  resolvedIds: string[];
};

/** Gives every new alert event its in-app notification. Safe to run again. */
async function notify(tx: Prisma.TransactionClient, dedupKeys: string[]) {
  const events = await tx.alertEvent.findMany({
    where: { dedupKey: { in: dedupKeys } },
    select: { id: true, userId: true },
  });
  await tx.notification.createMany({
    skipDuplicates: true,
    data: events.map((event) => ({ userId: event.userId, alertEventId: event.id })),
  });
}

/**
 * Stores the new arming state and, in the same transaction, the event the alert fired or the
 * events it resolved. The dedup key holds the alert and its epoch, so a repeated job cannot
 * make a second event (MONITORING §9).
 */
export function saveAlertEvaluation(
  prisma: PrismaClient,
  save: AlertEvaluationSave,
): Promise<AlertEvaluationResult> {
  return prisma.$transaction(async (tx) => {
    let eventId: string | null = null;
    let resolvedIds: string[] = [];

    if (save.fire) {
      const dedupKey = alertDedupKey({
        source: 'user_alert',
        sourceId: save.alertId,
        tokenId: save.tokenId,
        epochOrRiskEventId: String(save.next.epoch),
        severity: save.fire.severity,
      });
      const created = await tx.alertEvent.createMany({
        skipDuplicates: true,
        data: [
          {
            userId: save.userId,
            alertId: save.alertId,
            tokenId: save.tokenId,
            severity: save.fire.severity,
            title: save.fire.title,
            plainSummary: save.fire.plainSummary,
            evidenceJson: json(save.fire.evidence),
            suggestedAction: save.fire.suggestedAction,
            dedupKey,
            sourceObservedAt: save.fire.sourceObservedAt,
            detectedAt: save.now,
            isSimulated: save.fire.isSimulated,
          },
        ],
      });
      if (created.count > 0) {
        eventId = (await tx.alertEvent.findUniqueOrThrow({ where: { dedupKey } })).id;
        await notify(tx, [dedupKey]);
      }
    }

    if (save.resolve) {
      resolvedIds = (
        await tx.alertEvent.findMany({
          where: { alertId: save.alertId, state: { in: ['OPEN', 'ACKNOWLEDGED'] } },
          select: { id: true },
        })
      ).map((event) => event.id);
      await tx.alertEvent.updateMany({
        where: { id: { in: resolvedIds } },
        data: { state: 'RESOLVED' },
      });
    }

    const fired = save.fire !== null && eventId !== null;
    await tx.alert.update({
      where: { id: save.alertId },
      data: {
        lastEvaluatedAt: save.now,
        ...(save.skipped
          ? {}
          : {
              armed: save.next.armed,
              epoch: save.next.epoch,
              clearStreak: save.next.clearStreak,
              lastConditionValue: save.conditionValue,
            }),
        ...(fired
          ? { lastFiredAt: save.now, ...(save.mode === 'once' ? { status: 'FIRED' } : {}) }
          : {}),
      },
    });
    return { eventId, resolved: resolvedIds.length, resolvedIds };
  });
}

const DAY_MS = 24 * 3_600_000;

/** An event nobody touched for 24 hours expires; one whose risk event is still updating does not. */
export async function expireAlertEvents(prisma: PrismaClient, now: Date) {
  const cut = new Date(now.getTime() - DAY_MS);
  const { count } = await prisma.alertEvent.updateMany({
    where: {
      state: 'OPEN',
      updatedAt: { lt: cut },
      OR: [{ riskEventId: null }, { riskEvent: { lastUpdatedAt: { lt: cut } } }],
    },
    data: { state: 'EXPIRED' },
  });
  return count;
}
