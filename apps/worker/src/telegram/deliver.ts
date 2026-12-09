// Delivers alert events to Telegram (MONITORING §9, §11.2). Every outside effect comes in
// through `deps`, so the retry, throttle and block rules are tested without Telegram.
import type { DeliveryContext, DeliveryLogRow } from '@degenguard/database';
import {
  MAX_DELIVERY_ATTEMPTS,
  TELEGRAM_RETRY_DELAYS_MS,
  type DeliveryKind,
  type TelegramStatus,
} from '@degenguard/shared';

import { TelegramApiError } from './client.js';
import { alertText, digestText, resolvedText } from './format.js';
import type { Admission } from './throttle.js';

export type DeliverDeps = {
  load: (eventId: string) => Promise<DeliveryContext | null>;
  wasDelivered: (eventId: string, kind: DeliveryKind) => Promise<boolean>;
  log: (row: DeliveryLogRow) => Promise<void>;
  /** Sends HTML text. Throws a TelegramApiError when Telegram refuses. */
  send: (chatId: bigint, html: string) => Promise<void>;
  /** Waits for a free slot under the Bot API limits. */
  gate: (chatId: bigint) => Promise<void>;
  admit: (userId: string, critical: boolean) => Promise<Admission>;
  scheduleDigest: (userId: string, delayMs: number) => Promise<void>;
  markBlocked: (chatId: bigint) => Promise<void>;
  /** For a digest: the user's connection, and how many alerts were held back. */
  connectionFor: (userId: string) => Promise<{ chatId: bigint; status: TelegramStatus } | null>;
  digestCount: (userId: string) => Promise<number>;
  clearDigest: (userId: string) => Promise<void>;
  appUrl: string;
  now: () => Date;
};

export type DeliverOutcome =
  | { status: 'sent' | 'skipped' | 'failed' | 'blocked' }
  /** Try again after this many milliseconds. */
  | { status: 'retry'; delayMs: number };

const RANK: Record<string, number> = { info: 0, warning: 1, high: 2, critical: 3 };
const HIGH_RANK = 2;

/** What a failed send means: stop, or try again and when. */
function classify(error: unknown, attempt: number) {
  const api = error instanceof TelegramApiError ? error : null;
  const code = api?.code ?? 0;
  const message = api?.message ?? 'unexpected error';
  if (code === 403) return { action: 'blocked' as const, code, message };
  if (code === 400) return { action: 'failed' as const, code, message };
  if (attempt >= MAX_DELIVERY_ATTEMPTS) return { action: 'failed' as const, code, message };
  // Telegram says how long to wait when it is limiting us; otherwise the fixed schedule.
  const scheduled = TELEGRAM_RETRY_DELAYS_MS[attempt - 1] ?? TELEGRAM_RETRY_DELAYS_MS[0];
  const delayMs = code === 429 && api?.retryAfter !== undefined ? api.retryAfter * 1000 : scheduled;
  return { action: 'retry' as const, code, message, delayMs };
}

/** One try at sending, with the result written to the log. */
async function attemptSend(
  deps: DeliverDeps,
  target: { userId: string; chatId: bigint; eventId: string | null; kind: DeliveryLogRow['kind'] },
  html: string,
  attempt: number,
): Promise<DeliverOutcome> {
  await deps.gate(target.chatId);
  const started = deps.now().getTime();
  const base = { userId: target.userId, alertEventId: target.eventId, kind: target.kind, attempt };
  try {
    await deps.send(target.chatId, html);
    await deps.log({
      ...base,
      status: 'SENT',
      httpStatus: 200,
      latencyMs: deps.now().getTime() - started,
    });
    return { status: 'sent' };
  } catch (error) {
    const latencyMs = deps.now().getTime() - started;
    const result = classify(error, attempt);
    if (result.action === 'retry') {
      await deps.log({
        ...base,
        status: 'RETRY',
        httpStatus: result.code,
        error: result.message,
        latencyMs,
      });
      return { status: 'retry', delayMs: result.delayMs };
    }
    // 403: the user blocked the bot or deleted the chat. Stop sending until they /start again.
    if (result.action === 'blocked') await deps.markBlocked(target.chatId);
    await deps.log({
      ...base,
      status: 'FAILED',
      httpStatus: result.code,
      error: result.message,
      latencyMs,
    });
    return { status: result.action };
  }
}

/** Sends one alert event, or its resolution message, to the user's Telegram. */
export async function deliverTelegram(
  deps: DeliverDeps,
  job: { alertEventId: string; kind: DeliveryKind },
  attempt: number,
): Promise<DeliverOutcome> {
  const ctx = await deps.load(job.alertEventId);
  if (!ctx) return { status: 'skipped' };
  // A repeated job, or a retry after the send actually went through.
  if (await deps.wasDelivered(job.alertEventId, job.kind)) return { status: 'skipped' };

  const base = { userId: ctx.userId, alertEventId: ctx.eventId, kind: job.kind, attempt };
  const skip = async (reason: string): Promise<DeliverOutcome> => {
    await deps.log({ ...base, status: 'SKIPPED', error: reason });
    return { status: 'skipped' };
  };

  if (!ctx.telegram) return skip('telegram_not_connected');
  if (ctx.telegram.status !== 'ACTIVE')
    return skip(`connection_${ctx.telegram.status.toLowerCase()}`);

  if (job.kind === 'RESOLVED') {
    if (ctx.state !== 'RESOLVED') return skip('event_not_resolved');
    // Only for alerts that reached Telegram, and only the serious ones (MONITORING §10).
    if ((RANK[ctx.severity] ?? 0) < HIGH_RANK) return skip('below_high_severity');
    if (!(await deps.wasDelivered(ctx.eventId, 'ALERT'))) return skip('alert_not_sent_to_telegram');
    const text = resolvedText({ ...ctx }, deps.appUrl, deps.now());
    return attemptSend(
      deps,
      { userId: ctx.userId, chatId: ctx.telegram.chatId, eventId: ctx.eventId, kind: 'RESOLVED' },
      text,
      attempt,
    );
  }

  if (ctx.state !== 'OPEN') return skip('event_not_open');
  if (!ctx.telegramEnabled) return skip('telegram_off_for_this_alert');
  if ((RANK[ctx.severity] ?? 0) < (RANK[ctx.minSeverity] ?? 0))
    return skip('below_minimum_severity');

  // The throttle counts a message once, not again on each retry.
  if (attempt === 1) {
    const admission = await deps.admit(ctx.userId, ctx.severity === 'critical');
    if (!admission.send) {
      if (admission.digestInMs !== null)
        await deps.scheduleDigest(ctx.userId, admission.digestInMs);
      return skip('throttled');
    }
  }
  return attemptSend(
    deps,
    { userId: ctx.userId, chatId: ctx.telegram.chatId, eventId: ctx.eventId, kind: 'ALERT' },
    alertText({ ...ctx }, deps.appUrl),
    attempt,
  );
}

/** Sends the one message that stands in for the alerts the throttle held back. */
export async function sendDigest(
  deps: DeliverDeps,
  job: { userId: string },
  attempt: number,
): Promise<DeliverOutcome> {
  const count = await deps.digestCount(job.userId);
  if (count <= 0) return { status: 'skipped' };
  const connection = await deps.connectionFor(job.userId);
  if (connection?.status !== 'ACTIVE') {
    await deps.log({
      userId: job.userId,
      alertEventId: null,
      kind: 'DIGEST',
      attempt,
      status: 'SKIPPED',
      error: connection
        ? `connection_${connection.status.toLowerCase()}`
        : 'telegram_not_connected',
    });
    await deps.clearDigest(job.userId);
    return { status: 'skipped' };
  }
  const outcome = await attemptSend(
    deps,
    { userId: job.userId, chatId: connection.chatId, eventId: null, kind: 'DIGEST' },
    digestText(count, deps.appUrl),
    attempt,
  );
  // Cleared only once it went out, so a retry still knows how many were held back.
  if (outcome.status !== 'retry') await deps.clearDigest(job.userId);
  return outcome;
}
