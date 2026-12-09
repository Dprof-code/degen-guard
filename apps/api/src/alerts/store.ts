import type { AlertType, Severity } from '@degenguard/shared';
import type { AlertDefinition, AlertEventView, NotificationView } from '@degenguard/validation';

export type NewAlert = {
  type: AlertType;
  params: unknown;
  mode: 'once' | 'repeat';
  cooldownMinutes: number;
  channels: ('web' | 'telegram')[];
  minSeverityForTelegram: Severity;
  /** Set for target and stop alerts made from a position. */
  positionId?: string;
};

export type AlertPatch = {
  params?: unknown;
  status?: 'ACTIVE' | 'PAUSED';
  mode?: 'once' | 'repeat';
  cooldownMinutes?: number;
  channels?: ('web' | 'telegram')[];
  minSeverityForTelegram?: Severity;
};

export type EventFilter = {
  state?: AlertEventView['state'];
  severity?: Severity;
  cursor?: string;
  limit: number;
};

/** What the alert routes need from the database. Every call is scoped by the user. */
export type AlertStore = {
  tokenByMint: (mint: string) => Promise<{ id: string } | null>;
  /** True when the position is this user's, open, and in this token. */
  ownsPosition: (userId: string, positionId: string, tokenId: string) => Promise<boolean>;
  /** Alerts the user has that are not deleted. */
  alertCount: (userId: string) => Promise<number>;
  create: (userId: string, tokenId: string, alert: NewAlert) => Promise<AlertDefinition>;
  list: (
    userId: string,
    filter: { mint?: string; status?: AlertDefinition['status'] },
  ) => Promise<AlertDefinition[]>;
  /** Null when the alert is not this user's or was deleted. */
  get: (userId: string, id: string) => Promise<AlertDefinition | null>;
  /** `rearm` starts the alert fresh: armed, a new epoch, no clear count. */
  update: (
    userId: string,
    id: string,
    patch: AlertPatch,
    rearm: boolean,
  ) => Promise<AlertDefinition | null>;
  remove: (userId: string, id: string) => Promise<boolean>;
  events: (
    userId: string,
    filter: EventFilter,
  ) => Promise<{ data: AlertEventView[]; nextCursor: string | null }>;
  event: (userId: string, id: string) => Promise<AlertEventView | null>;
  /** OPEN becomes ACKNOWLEDGED; any other state is returned unchanged. */
  acknowledge: (userId: string, id: string) => Promise<AlertEventView | null>;
  notifications: (
    userId: string,
    since: Date | null,
  ) => Promise<{ data: NotificationView[]; unread: number }>;
  /** How many notifications changed. */
  markRead: (userId: string, selection: { ids: string[] } | { all: true }) => Promise<number>;
};
