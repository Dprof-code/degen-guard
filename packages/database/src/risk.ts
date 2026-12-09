// Risk events and their fan-out to users (MONITORING §7 and §9).
import { createHash } from 'node:crypto';

import type { Severity } from '@degenguard/shared';

import { Prisma, type PrismaClient } from './generated/prisma/client.js';

const json = (value: unknown) => value as Prisma.InputJsonValue;

export type StoredRuleState = {
  state: 'clear' | 'candidate' | 'active';
  severity: Severity | null;
  clearStreak: number;
  memo: Record<string, unknown> | null;
  riskEventId: string | null;
};

/** The state of every rule for one token, by rule code. */
export async function readRuleStates(prisma: PrismaClient, tokenId: string) {
  const rows = await prisma.riskRuleState.findMany({ where: { tokenId } });
  return new Map<string, StoredRuleState>(
    rows.map((row) => [
      row.ruleCode,
      {
        state: row.state === 'resolved' ? 'clear' : row.state,
        severity: row.severity,
        clearStreak: row.clearStreak,
        memo: (row.memo ?? null) as Record<string, unknown> | null,
        riskEventId: row.riskEventId,
      },
    ]),
  );
}

export type RuleStep = {
  tokenId: string;
  ruleCode: string;
  next: Omit<StoredRuleState, 'riskEventId'>;
  /** What the step did to the risk event, if anything. */
  change: 'open' | 'escalate' | 'update' | 'resolve' | null;
  severity: Severity;
  evidence: Record<string, unknown>;
  snapshotRefs: Record<string, unknown>;
  isSimulated: boolean;
  now: Date;
};

export type RiskChange = { riskEventId: string; kind: 'opened' | 'escalated' | 'resolved' };

/** Stores a rule's new state and, in the same transaction, the risk event it opens or closes. */
export function saveRuleStep(prisma: PrismaClient, step: RuleStep): Promise<RiskChange | null> {
  return prisma.$transaction(async (tx) => {
    const key = { tokenId_ruleCode: { tokenId: step.tokenId, ruleCode: step.ruleCode } };
    const existing = await tx.riskRuleState.findUnique({ where: key });
    let riskEventId = existing?.riskEventId ?? null;
    let result: RiskChange | null = null;

    if (step.change === 'open') {
      const event = await tx.riskEvent.create({
        data: {
          tokenId: step.tokenId,
          ruleCode: step.ruleCode,
          severity: step.severity,
          state: 'active',
          evidenceJson: json(step.evidence),
          snapshotRefsJson: json(step.snapshotRefs),
          firstDetectedAt: step.now,
          lastUpdatedAt: step.now,
          isSimulated: step.isSimulated,
        },
      });
      riskEventId = event.id;
      result = { riskEventId: event.id, kind: 'opened' };
    } else if (riskEventId && (step.change === 'escalate' || step.change === 'update')) {
      await tx.riskEvent.update({
        where: { id: riskEventId },
        data: {
          ...(step.change === 'escalate' ? { severity: step.severity } : {}),
          evidenceJson: json(step.evidence),
          snapshotRefsJson: json(step.snapshotRefs),
          lastUpdatedAt: step.now,
        },
      });
      if (step.change === 'escalate') result = { riskEventId, kind: 'escalated' };
    } else if (riskEventId && step.change === 'resolve') {
      await tx.riskEvent.update({
        where: { id: riskEventId },
        data: { state: 'resolved', resolvedAt: step.now, lastUpdatedAt: step.now },
      });
      result = { riskEventId, kind: 'resolved' };
      riskEventId = null;
    }

    const data = {
      state: step.next.state,
      severity: step.next.severity,
      clearStreak: step.next.clearStreak,
      memo: step.next.memo === null ? Prisma.JsonNull : json(step.next.memo),
      riskEventId,
    };
    await tx.riskRuleState.upsert({
      where: key,
      create: { tokenId: step.tokenId, ruleCode: step.ruleCode, ...data },
      update: data,
    });
    return result;
  });
}

/** The newest stored snapshot rows, so a risk event can point at what it was judged on. */
export async function readLatestSnapshotRefs(prisma: PrismaClient, tokenId: string) {
  const [token, pool] = await Promise.all([
    prisma.tokenSnapshot.findFirst({
      where: { tokenId },
      orderBy: { observedAt: 'desc' },
      select: { id: true, observedAt: true },
    }),
    prisma.poolSnapshot.findFirst({
      where: { pool: { tokenId } },
      orderBy: { observedAt: 'desc' },
      select: { id: true, observedAt: true },
    }),
  ]);
  return {
    tokenSnapshotId: token?.id ?? null,
    poolSnapshotId: pool?.id ?? null,
    observedAt: (pool?.observedAt ?? token?.observedAt)?.toISOString() ?? null,
  };
}

export async function readTokenForRisk(prisma: PrismaClient, mint: string) {
  const token = await prisma.token.findUnique({
    where: { mint },
    select: { id: true, symbol: true, isSimulated: true, monitoring: { select: { tier: true } } },
  });
  if (!token) return null;
  return {
    id: token.id,
    symbol: token.symbol,
    isSimulated: token.isSimulated,
    tier: token.monitoring?.tier ?? null,
  };
}

const rank = (severity: Severity) => ['info', 'warning', 'high', 'critical'].indexOf(severity);
const DEFAULT_MIN_SEVERITY: Severity = 'high';

export const alertDedupKey = (parts: {
  source: 'user_alert' | 'risk_event';
  sourceId: string;
  tokenId: string;
  epochOrRiskEventId: string;
  severity: Severity;
}) =>
  createHash('sha256')
    .update(
      [parts.source, parts.sourceId, parts.tokenId, parts.epochOrRiskEventId, parts.severity].join(
        '|',
      ),
    )
    .digest('hex');

export type AlertMessage = { title: string; plainSummary: string; suggestedAction: string };

const minSeverityOf = (params: unknown): Severity => {
  const value =
    typeof params === 'object' && params !== null && 'minSeverity' in params
      ? params.minSeverity
      : null;
  return value === 'info' || value === 'warning' || value === 'high' || value === 'critical'
    ? value
    : DEFAULT_MIN_SEVERITY;
};

/**
 * Tells every user who watches the token (or has a SAFETY_RISK alert for it) about a risk
 * event. One event per user and severity: a repeat of the same job changes nothing, and a
 * higher severity supersedes the earlier event. The dedup key is per user because the
 * unique constraint is global (D-105).
 */
export function fanOutRiskEvent(
  prisma: PrismaClient,
  riskEventId: string,
  message: AlertMessage,
  now: Date,
) {
  return prisma.$transaction(async (tx) => {
    const event = await tx.riskEvent.findUnique({ where: { id: riskEventId } });
    if (event?.state !== 'active') return { created: 0, superseded: 0, eventIds: [] as string[] };
    const severity = event.severity;

    const [alerts, watchers, holders] = await Promise.all([
      tx.alert.findMany({
        where: { tokenId: event.tokenId, type: 'SAFETY_RISK', status: 'ACTIVE' },
        select: { id: true, userId: true, params: true },
      }),
      tx.watchlistToken.findMany({
        where: { tokenId: event.tokenId },
        select: { watchlist: { select: { userId: true } } },
      }),
      // People holding the token hear about its risks too (FR-ALERT-05).
      tx.position.findMany({
        where: { tokenId: event.tokenId, status: 'OPEN' },
        select: { userId: true },
      }),
    ]);
    const recipients = new Map<string, { alertId: string | null; min: Severity }>();
    for (const { watchlist } of watchers) {
      recipients.set(watchlist.userId, { alertId: null, min: DEFAULT_MIN_SEVERITY });
    }
    for (const { userId } of holders) {
      recipients.set(userId, { alertId: null, min: DEFAULT_MIN_SEVERITY });
    }
    for (const alert of alerts) {
      recipients.set(alert.userId, { alertId: alert.id, min: minSeverityOf(alert.params) });
    }
    const wanted = [...recipients].filter(([, r]) => rank(severity) >= rank(r.min));
    if (wanted.length === 0) return { created: 0, superseded: 0, eventIds: [] as string[] };

    const superseded = await tx.alertEvent.updateMany({
      where: {
        riskEventId,
        userId: { in: wanted.map(([userId]) => userId) },
        state: { in: ['OPEN', 'ACKNOWLEDGED'] },
        severity: { not: severity },
      },
      data: { state: 'SUPERSEDED' },
    });
    const sourceObservedAt =
      typeof (event.snapshotRefsJson as { observedAt?: unknown } | null)?.observedAt === 'string'
        ? new Date((event.snapshotRefsJson as { observedAt: string }).observedAt)
        : null;
    const created = await tx.alertEvent.createMany({
      skipDuplicates: true,
      data: wanted.map(([userId, recipient]) => ({
        userId,
        alertId: recipient.alertId,
        riskEventId,
        tokenId: event.tokenId,
        severity,
        title: message.title,
        plainSummary: message.plainSummary,
        evidenceJson: json(event.evidenceJson),
        suggestedAction: message.suggestedAction,
        dedupKey: alertDedupKey({
          source: 'risk_event',
          sourceId: userId,
          tokenId: event.tokenId,
          epochOrRiskEventId: riskEventId,
          severity,
        }),
        sourceObservedAt,
        detectedAt: now,
        isSimulated: event.isSimulated,
      })),
    });
    // Each new event gets its in-app copy (a repeated job finds the copies already there).
    const keys = wanted.map(([userId]) =>
      alertDedupKey({
        source: 'risk_event',
        sourceId: userId,
        tokenId: event.tokenId,
        epochOrRiskEventId: riskEventId,
        severity,
      }),
    );
    const events = await tx.alertEvent.findMany({
      where: { dedupKey: { in: keys } },
      select: { id: true, userId: true },
    });
    await tx.notification.createMany({
      skipDuplicates: true,
      data: events.map((e) => ({ userId: e.userId, alertEventId: e.id })),
    });
    // Every event of this change, so delivery can be queued for each. A repeated job returns
    // the same ids, and delivery ignores what it has already sent.
    return {
      created: created.count,
      superseded: superseded.count,
      eventIds: events.map((e) => e.id),
    };
  });
}

/** A resolved risk event closes the alert events it created (MONITORING §10). */
export async function resolveAlertEvents(prisma: PrismaClient, riskEventId: string) {
  return prisma.$transaction(async (tx) => {
    const open = await tx.alertEvent.findMany({
      where: { riskEventId, state: { in: ['OPEN', 'ACKNOWLEDGED'] } },
      select: { id: true },
    });
    const ids = open.map((event) => event.id);
    await tx.alertEvent.updateMany({ where: { id: { in: ids } }, data: { state: 'RESOLVED' } });
    return { count: ids.length, ids };
  });
}

/** What the fan-out needs to write the message: the event and the token's symbol. */
export async function readRiskEvent(prisma: PrismaClient, riskEventId: string) {
  const event = await prisma.riskEvent.findUnique({
    where: { id: riskEventId },
    include: { token: { select: { symbol: true } } },
  });
  if (!event) return null;
  return {
    ruleCode: event.ruleCode,
    severity: event.severity,
    state: event.state,
    evidence: (event.evidenceJson ?? {}) as Record<string, unknown>,
    symbol: event.token.symbol,
    isSimulated: event.isSimulated,
  };
}
