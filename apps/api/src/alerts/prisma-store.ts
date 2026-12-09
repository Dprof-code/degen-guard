import type { PrismaClient } from '@degenguard/database';
import type { AlertDefinition, AlertEventView, NotificationView } from '@degenguard/validation';

import type { AlertStore } from './store.js';

type AlertRow = {
  id: string;
  type: AlertDefinition['type'];
  params: unknown;
  mode: AlertDefinition['mode'];
  cooldownMinutes: number;
  channels: string[];
  minSeverityForTelegram: AlertDefinition['minSeverityForTelegram'];
  status: AlertDefinition['status'];
  positionId: string | null;
  armed: boolean;
  epoch: number;
  lastConditionValue: string | null;
  lastEvaluatedAt: Date | null;
  createdAt: Date;
  token: { mint: string; symbol: string | null };
};

const alertInclude = { token: { select: { mint: true, symbol: true } } } as const;

const presentAlert = (row: AlertRow): AlertDefinition => ({
  id: row.id,
  mint: row.token.mint,
  symbol: row.token.symbol,
  type: row.type,
  params: row.params,
  mode: row.mode,
  cooldownMinutes: row.cooldownMinutes,
  channels: row.channels.filter((c): c is 'web' | 'telegram' => c === 'web' || c === 'telegram'),
  minSeverityForTelegram: row.minSeverityForTelegram,
  status: row.status,
  positionId: row.positionId,
  armed: row.armed,
  epoch: row.epoch,
  lastConditionValue: row.lastConditionValue,
  lastEvaluatedAt: row.lastEvaluatedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

type EventRow = {
  id: string;
  alertId: string | null;
  riskEventId: string | null;
  severity: AlertEventView['severity'];
  state: AlertEventView['state'];
  title: string;
  plainSummary: string;
  suggestedAction: string;
  evidenceJson: unknown;
  sourceObservedAt: Date | null;
  detectedAt: Date;
  createdAt: Date;
  isSimulated: boolean;
  token: { mint: string; symbol: string | null };
};

const eventInclude = { token: { select: { mint: true, symbol: true } } } as const;

const presentEvent = (row: EventRow): AlertEventView => ({
  id: row.id,
  alertId: row.alertId,
  riskEventId: row.riskEventId,
  mint: row.token.mint,
  symbol: row.token.symbol,
  severity: row.severity,
  state: row.state,
  title: row.title,
  plainSummary: row.plainSummary,
  suggestedAction: row.suggestedAction,
  evidence: row.evidenceJson,
  sourceObservedAt: row.sourceObservedAt?.toISOString() ?? null,
  detectedAt: row.detectedAt.toISOString(),
  createdAt: row.createdAt.toISOString(),
  isSimulated: row.isSimulated,
});

const NOTIFICATION_LIMIT = 50;

export function prismaAlertStore(prisma: PrismaClient): AlertStore {
  return {
    tokenByMint: (mint) => prisma.token.findUnique({ where: { mint }, select: { id: true } }),
    alertCount: (userId) => prisma.alert.count({ where: { userId, status: { not: 'DELETED' } } }),

    async ownsPosition(userId, positionId, tokenId) {
      const found = await prisma.position.findFirst({
        where: { id: positionId, userId, tokenId, status: 'OPEN' },
        select: { id: true },
      });
      return found !== null;
    },

    async create(userId, tokenId, alert) {
      const row = await prisma.alert.create({
        data: {
          userId,
          tokenId,
          positionId: alert.positionId ?? null,
          type: alert.type,
          params: alert.params as object,
          mode: alert.mode,
          cooldownMinutes: alert.cooldownMinutes,
          channels: alert.channels,
          minSeverityForTelegram: alert.minSeverityForTelegram,
        },
        include: alertInclude,
      });
      return presentAlert(row);
    },

    async list(userId, filter) {
      const rows = await prisma.alert.findMany({
        where: {
          userId,
          status: filter.status ?? { not: 'DELETED' },
          ...(filter.mint ? { token: { mint: filter.mint } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        include: alertInclude,
      });
      return rows.map(presentAlert);
    },

    async get(userId, id) {
      const row = await prisma.alert.findFirst({
        where: { id, userId, status: { not: 'DELETED' } },
        include: alertInclude,
      });
      return row ? presentAlert(row) : null;
    },

    async update(userId, id, patch, rearm) {
      const existing = await prisma.alert.findFirst({
        where: { id, userId, status: { not: 'DELETED' } },
        select: { id: true, epoch: true },
      });
      if (!existing) return null;
      const row = await prisma.alert.update({
        where: { id },
        data: {
          ...(patch.params === undefined ? {} : { params: patch.params as object }),
          ...(patch.status === undefined ? {} : { status: patch.status }),
          ...(patch.mode === undefined ? {} : { mode: patch.mode }),
          ...(patch.cooldownMinutes === undefined
            ? {}
            : { cooldownMinutes: patch.cooldownMinutes }),
          ...(patch.channels === undefined ? {} : { channels: patch.channels }),
          ...(patch.minSeverityForTelegram === undefined
            ? {}
            : { minSeverityForTelegram: patch.minSeverityForTelegram }),
          ...(rearm
            ? { armed: true, epoch: existing.epoch + 1, clearStreak: 0, lastConditionValue: null }
            : {}),
        },
        include: alertInclude,
      });
      return presentAlert(row);
    },

    async remove(userId, id) {
      const { count } = await prisma.alert.updateMany({
        where: { id, userId, status: { not: 'DELETED' } },
        data: { status: 'DELETED' },
      });
      return count > 0;
    },

    async events(userId, filter) {
      const rows = await prisma.alertEvent.findMany({
        where: {
          userId,
          ...(filter.state ? { state: filter.state } : {}),
          ...(filter.severity ? { severity: filter.severity } : {}),
          ...(filter.cursor ? { id: { lt: filter.cursor } } : {}),
        },
        // Ids are time-ordered (UUIDv7), so the id is a stable cursor.
        orderBy: { id: 'desc' },
        take: filter.limit + 1,
        include: eventInclude,
      });
      const page = rows.slice(0, filter.limit);
      const next = rows.length > filter.limit ? (page.at(-1)?.id ?? null) : null;
      return { data: page.map(presentEvent), nextCursor: next };
    },

    async event(userId, id) {
      const row = await prisma.alertEvent.findFirst({
        where: { id, userId },
        include: eventInclude,
      });
      return row ? presentEvent(row) : null;
    },

    async acknowledge(userId, id) {
      await prisma.alertEvent.updateMany({
        where: { id, userId, state: 'OPEN' },
        data: { state: 'ACKNOWLEDGED' },
      });
      const row = await prisma.alertEvent.findFirst({
        where: { id, userId },
        include: eventInclude,
      });
      return row ? presentEvent(row) : null;
    },

    async notifications(userId, since) {
      const [rows, unread] = await Promise.all([
        prisma.notification.findMany({
          where: { userId, ...(since ? { createdAt: { gt: since } } : {}) },
          orderBy: { id: 'desc' },
          take: NOTIFICATION_LIMIT,
          include: { alertEvent: { include: eventInclude } },
        }),
        prisma.notification.count({ where: { userId, readAt: null } }),
      ]);
      const data: NotificationView[] = rows.map((row) => ({
        id: row.id,
        readAt: row.readAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        event: presentEvent(row.alertEvent),
      }));
      return { data, unread };
    },

    async markRead(userId, selection) {
      const { count } = await prisma.notification.updateMany({
        where: {
          userId,
          readAt: null,
          ...('ids' in selection ? { id: { in: selection.ids } } : {}),
        },
        data: { readAt: new Date() },
      });
      return count;
    },
  };
}
