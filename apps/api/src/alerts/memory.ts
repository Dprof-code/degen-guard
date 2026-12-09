import { randomUUID } from 'node:crypto';

import type { AlertDefinition, AlertEventView, NotificationView } from '@degenguard/validation';

import type { AlertStore } from './store.js';

type StoredAlert = AlertDefinition & { userId: string; tokenId: string; clearStreak: number };
type OwnedPosition = { userId: string; tokenId: string };
type StoredEvent = AlertEventView & { userId: string };
type StoredNotification = {
  id: string;
  userId: string;
  eventId: string;
  readAt: string | null;
  createdAt: string;
};

const T = '2026-12-09T12:00:00.000Z';

/** In-memory stand-in so route tests need no database. Tokens are added with `knowToken`. */
export function memoryAlertStore() {
  const tokens = new Map<string, { id: string; mint: string }>();
  const alerts: StoredAlert[] = [];
  const positions = new Map<string, OwnedPosition>();
  const events: StoredEvent[] = [];
  const notifications: StoredNotification[] = [];
  let tick = 0;
  // Ids that sort by creation, like UUIDv7.
  const nextId = () => `${String(++tick).padStart(8, '0')}-0000-4000-8000-000000000000`;

  const present = (alert: StoredAlert): AlertDefinition => ({
    id: alert.id,
    mint: alert.mint,
    symbol: alert.symbol,
    positionId: alert.positionId,
    type: alert.type,
    params: alert.params,
    mode: alert.mode,
    cooldownMinutes: alert.cooldownMinutes,
    channels: alert.channels,
    minSeverityForTelegram: alert.minSeverityForTelegram,
    status: alert.status,
    armed: alert.armed,
    epoch: alert.epoch,
    lastConditionValue: alert.lastConditionValue,
    lastEvaluatedAt: alert.lastEvaluatedAt,
    createdAt: alert.createdAt,
  });
  const view = (event: StoredEvent): AlertEventView => ({
    id: event.id,
    alertId: event.alertId,
    riskEventId: event.riskEventId,
    mint: event.mint,
    symbol: event.symbol,
    severity: event.severity,
    state: event.state,
    title: event.title,
    plainSummary: event.plainSummary,
    suggestedAction: event.suggestedAction,
    evidence: event.evidence,
    sourceObservedAt: event.sourceObservedAt,
    detectedAt: event.detectedAt,
    createdAt: event.createdAt,
    isSimulated: event.isSimulated,
  });
  const mine = (userId: string, id: string) =>
    alerts.find((a) => a.id === id && a.userId === userId && a.status !== 'DELETED');

  const store: AlertStore = {
    tokenByMint: (mint) => Promise.resolve(tokens.get(mint) ?? null),
    ownsPosition(userId, positionId, tokenId) {
      const position = positions.get(positionId);
      return Promise.resolve(position?.userId === userId && position.tokenId === tokenId);
    },
    alertCount: (userId) =>
      Promise.resolve(alerts.filter((a) => a.userId === userId && a.status !== 'DELETED').length),
    create(userId, tokenId, alert) {
      const token = [...tokens.values()].find((t) => t.id === tokenId);
      const stored: StoredAlert = {
        id: randomUUID(),
        userId,
        tokenId,
        clearStreak: 0,
        mint: token?.mint ?? '',
        symbol: null,
        positionId: alert.positionId ?? null,
        type: alert.type,
        params: alert.params,
        mode: alert.mode,
        cooldownMinutes: alert.cooldownMinutes,
        channels: alert.channels,
        minSeverityForTelegram: alert.minSeverityForTelegram,
        status: 'ACTIVE',
        armed: true,
        epoch: 0,
        lastConditionValue: null,
        lastEvaluatedAt: null,
        createdAt: T,
      };
      alerts.push(stored);
      return Promise.resolve(present(stored));
    },
    list: (userId, filter) =>
      Promise.resolve(
        alerts
          .filter(
            (a) =>
              a.userId === userId &&
              (filter.status ? a.status === filter.status : a.status !== 'DELETED') &&
              (!filter.mint || a.mint === filter.mint),
          )
          .map(present),
      ),
    get: (userId, id) => {
      const alert = mine(userId, id);
      return Promise.resolve(alert ? present(alert) : null);
    },
    update(userId, id, patch, rearm) {
      const alert = mine(userId, id);
      if (!alert) return Promise.resolve(null);
      if (patch.params !== undefined) alert.params = patch.params;
      if (patch.status) alert.status = patch.status;
      if (patch.mode) alert.mode = patch.mode;
      if (patch.cooldownMinutes !== undefined) alert.cooldownMinutes = patch.cooldownMinutes;
      if (patch.channels) alert.channels = patch.channels;
      if (patch.minSeverityForTelegram) alert.minSeverityForTelegram = patch.minSeverityForTelegram;
      if (rearm) {
        alert.armed = true;
        alert.epoch += 1;
        alert.clearStreak = 0;
        alert.lastConditionValue = null;
      }
      return Promise.resolve(present(alert));
    },
    remove(userId, id) {
      const alert = mine(userId, id);
      if (alert) alert.status = 'DELETED';
      return Promise.resolve(alert !== undefined);
    },
    events(userId, filter) {
      const all = events
        .filter(
          (e) =>
            e.userId === userId &&
            (!filter.state || e.state === filter.state) &&
            (!filter.severity || e.severity === filter.severity) &&
            (!filter.cursor || e.id < filter.cursor),
        )
        .sort((a, b) => (a.id < b.id ? 1 : -1));
      const page = all.slice(0, filter.limit);
      const next = all.length > filter.limit ? (page.at(-1)?.id ?? null) : null;
      return Promise.resolve({ data: page.map(view), nextCursor: next });
    },
    event: (userId, id) => {
      const event = events.find((e) => e.id === id && e.userId === userId);
      return Promise.resolve(event ? view(event) : null);
    },
    acknowledge(userId, id) {
      const event = events.find((e) => e.id === id && e.userId === userId);
      if (event?.state === 'OPEN') event.state = 'ACKNOWLEDGED';
      return Promise.resolve(event ? view(event) : null);
    },
    notifications(userId, since) {
      const own = notifications.filter((n) => n.userId === userId);
      const data: NotificationView[] = own
        .filter((n) => !since || Date.parse(n.createdAt) > since.getTime())
        .sort((a, b) => (a.id < b.id ? 1 : -1))
        .flatMap((n) => {
          const event = events.find((e) => e.id === n.eventId);
          return event
            ? [{ id: n.id, readAt: n.readAt, createdAt: n.createdAt, event: view(event) }]
            : [];
        });
      return Promise.resolve({ data, unread: own.filter((n) => n.readAt === null).length });
    },
    markRead(userId, selection) {
      let changed = 0;
      for (const n of notifications) {
        const selected = 'all' in selection || selection.ids.includes(n.id);
        if (n.userId === userId && n.readAt === null && selected) {
          n.readAt = T;
          changed += 1;
        }
      }
      return Promise.resolve(changed);
    },
  };

  return {
    store,
    alerts,
    /** Lets alerts be linked to a position without a positions store. */
    seedPosition(userId: string, tokenId: string) {
      const id = randomUUID();
      positions.set(id, { userId, tokenId });
      return id;
    },
    knowToken(mint: string) {
      const token = { id: randomUUID(), mint };
      tokens.set(mint, token);
      return token;
    },
    /** An alert event with its notification, as the worker would have made them. */
    seedEvent(userId: string, overrides: Partial<StoredEvent> = {}) {
      const id = nextId();
      const event: StoredEvent = {
        id,
        userId,
        alertId: null,
        riskEventId: null,
        mint: 'So11111111111111111111111111111111111111112',
        symbol: 'XYZ',
        severity: 'high',
        state: 'OPEN',
        title: 'Liquidity on $XYZ fell quickly',
        plainSummary: 'Liquidity fell 46%.',
        suggestedAction: 'Review your position.',
        evidence: { before: 100, after: 54 },
        sourceObservedAt: T,
        detectedAt: T,
        createdAt: T,
        isSimulated: false,
        ...overrides,
      };
      events.push(event);
      notifications.push({
        id: nextId(),
        userId,
        eventId: id,
        readAt: null,
        createdAt: event.createdAt,
      });
      return event;
    },
  };
}
