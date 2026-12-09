// What delivering an alert event to Telegram reads and records (MONITORING §11.2).
import type { AlertEventState, Severity, TelegramStatus } from '@degenguard/shared';

import type { PrismaClient } from './generated/prisma/client.js';

export type DeliveryContext = {
  eventId: string;
  userId: string;
  state: AlertEventState;
  severity: Severity;
  title: string;
  plainSummary: string;
  suggestedAction: string;
  sourceObservedAt: Date | null;
  detectedAt: Date;
  isSimulated: boolean;
  mint: string;
  symbol: string | null;
  /** Null when the user has not connected Telegram. */
  telegram: { chatId: bigint; status: TelegramStatus } | null;
  /** False when the alert that produced the event is web-only. */
  telegramEnabled: boolean;
  /** Events below this severity stay on the web. */
  minSeverity: Severity;
};

const DEFAULT_MIN_SEVERITY: Severity = 'high';

/** The event with everything needed to decide whether and where to send it. */
export async function readDeliveryContext(
  prisma: PrismaClient,
  eventId: string,
): Promise<DeliveryContext | null> {
  const event = await prisma.alertEvent.findUnique({
    where: { id: eventId },
    include: {
      token: { select: { mint: true, symbol: true } },
      alert: { select: { channels: true, minSeverityForTelegram: true } },
      user: {
        select: {
          telegram: { select: { chatId: true, status: true } },
          settings: { select: { telegramMinSeverity: true } },
        },
      },
    },
  });
  if (!event) return null;
  return {
    eventId: event.id,
    userId: event.userId,
    state: event.state,
    severity: event.severity,
    title: event.title,
    plainSummary: event.plainSummary,
    suggestedAction: event.suggestedAction,
    sourceObservedAt: event.sourceObservedAt,
    detectedAt: event.detectedAt,
    isSimulated: event.isSimulated,
    mint: event.token.mint,
    symbol: event.token.symbol,
    telegram: event.user.telegram,
    // An event from a risk watch has no alert of its own: it follows the user's setting.
    telegramEnabled: event.alert ? event.alert.channels.includes('telegram') : true,
    minSeverity:
      event.alert?.minSeverityForTelegram ??
      event.user.settings?.telegramMinSeverity ??
      DEFAULT_MIN_SEVERITY,
  };
}

export type DeliveryLogRow = {
  userId: string;
  alertEventId: string | null;
  kind: 'ALERT' | 'RESOLVED' | 'DIGEST';
  attempt: number;
  status: 'SENT' | 'RETRY' | 'FAILED' | 'SKIPPED';
  httpStatus?: number | null;
  /** What went wrong, or why it was skipped. Never message text or the bot token. */
  error?: string | null;
  latencyMs?: number | null;
};

export async function writeDeliveryLog(prisma: PrismaClient, row: DeliveryLogRow): Promise<void> {
  await prisma.notificationLog.create({
    data: {
      userId: row.userId,
      alertEventId: row.alertEventId,
      channel: 'telegram',
      kind: row.kind,
      attempt: row.attempt,
      status: row.status,
      httpStatus: row.httpStatus ?? null,
      error: row.error ?? null,
      latencyMs: row.latencyMs ?? null,
    },
  });
}

/** Whether this kind of message was already sent for the event. */
export async function wasDelivered(
  prisma: PrismaClient,
  alertEventId: string,
  kind: 'ALERT' | 'RESOLVED',
): Promise<boolean> {
  const row = await prisma.notificationLog.findFirst({
    where: { alertEventId, kind, status: 'SENT' },
    select: { id: true },
  });
  return row !== null;
}

/** The delivery history of one event, oldest first (for the event page). */
export function readDeliveryLogs(prisma: PrismaClient, alertEventId: string) {
  return prisma.notificationLog.findMany({
    where: { alertEventId },
    orderBy: { createdAt: 'asc' },
    select: {
      kind: true,
      attempt: true,
      status: true,
      httpStatus: true,
      error: true,
      latencyMs: true,
      createdAt: true,
    },
  });
}
