import type { DeliveryContext, DeliveryLogRow } from '@degenguard/database';
import { MAX_DELIVERY_ATTEMPTS, type DeliveryKind } from '@degenguard/shared';
import { describe, expect, it, vi } from 'vitest';

import { TelegramApiError } from './client.js';
import { deliverTelegram, sendDigest, type DeliverDeps } from './deliver.js';
import { createThrottle, type CounterStore } from './throttle.js';

const APP = 'https://app.example';
const NOW = new Date('2026-12-09T14:18:00Z');
const CHAT = 7_000_000_001n;

const context = (overrides: Partial<DeliveryContext> = {}): DeliveryContext => ({
  eventId: 'e1',
  userId: 'u1',
  state: 'OPEN',
  severity: 'high',
  title: 'Liquidity on $XYZ fell 46%',
  plainSummary: 'Liquidity fell.',
  suggestedAction: 'Review your position.',
  sourceObservedAt: new Date('2026-12-09T14:17:00Z'),
  detectedAt: new Date('2026-12-09T14:17:41Z'),
  isSimulated: false,
  mint: 'So11111111111111111111111111111111111111112',
  symbol: 'XYZ',
  telegram: { chatId: CHAT, status: 'ACTIVE' },
  telegramEnabled: true,
  minSeverity: 'high',
  ...overrides,
});

function memoryCounters(): CounterStore {
  const data = new Map<string, number>();
  const claimed = new Set<string>();
  return {
    incr: (key) => {
      const count = (data.get(key) ?? 0) + 1;
      data.set(key, count);
      return Promise.resolve({ count, ttlMs: 600_000 });
    },
    claim: (key) => {
      if (claimed.has(key)) return Promise.resolve(false);
      claimed.add(key);
      return Promise.resolve(true);
    },
    get: (key) => Promise.resolve(data.get(key) ?? 0),
    clear: (key) => {
      data.delete(key);
      return Promise.resolve();
    },
  };
}

type Send = (chatId: bigint, html: string) => Promise<void>;

function setup(options: { events?: DeliveryContext[]; send?: Send } = {}) {
  const events = new Map((options.events ?? [context()]).map((e) => [e.eventId, e]));
  const logs: DeliveryLogRow[] = [];
  const messages: string[] = [];
  const blocked: bigint[] = [];
  const digests: { userId: string; delayMs: number }[] = [];
  const throttle = createThrottle(memoryCounters(), { max: 10, windowSeconds: 600 });
  const send: Send =
    options.send ??
    ((_chat, html) => {
      messages.push(html);
      return Promise.resolve();
    });
  const gate = vi.fn(() => Promise.resolve());

  const deps: DeliverDeps = {
    load: (id) => Promise.resolve(events.get(id) ?? null),
    wasDelivered: (id, kind) =>
      Promise.resolve(
        logs.some((l) => l.alertEventId === id && l.kind === kind && l.status === 'SENT'),
      ),
    log: (row) => {
      logs.push(row);
      return Promise.resolve();
    },
    send: (chat, html) => send(chat, html),
    gate,
    admit: (userId, critical) => throttle.admit(userId, critical),
    scheduleDigest: (userId, delayMs) => {
      digests.push({ userId, delayMs });
      return Promise.resolve();
    },
    markBlocked: (chatId) => {
      blocked.push(chatId);
      for (const [id, e] of events) {
        if (e.telegram?.chatId === chatId) {
          events.set(id, { ...e, telegram: { chatId, status: 'BLOCKED' } });
        }
      }
      return Promise.resolve();
    },
    connectionFor: (userId) => {
      const found = [...events.values()].find((e) => e.userId === userId);
      return Promise.resolve(found?.telegram ?? null);
    },
    digestCount: (userId) => throttle.digestCount(userId),
    clearDigest: (userId) => throttle.clearDigest(userId),
    appUrl: APP,
    now: () => NOW,
  };
  const job = (alertEventId = 'e1', kind: DeliveryKind = 'ALERT') => ({ alertEventId, kind });
  return { deps, events, logs, messages, blocked, digests, gate, job };
}

describe('MONITORING §17 test 7: Telegram answers 429, then 200', () => {
  it('delivers one message and writes two log rows', async () => {
    let calls = 0;
    const accepted: string[] = [];
    const { deps, logs, job } = setup({
      send: (_chat, html) => {
        calls += 1;
        if (calls === 1) {
          return Promise.reject(new TelegramApiError('sendMessage', 429, 'Too Many Requests', 7));
        }
        accepted.push(html);
        return Promise.resolve();
      },
    });
    const first = await deliverTelegram(deps, job(), 1);
    // Waits as long as Telegram asked, not the fixed schedule.
    expect(first).toEqual({ status: 'retry', delayMs: 7_000 });
    const second = await deliverTelegram(deps, job(), 2);
    expect(second).toEqual({ status: 'sent' });
    expect(accepted).toHaveLength(1);
    expect(logs).toHaveLength(2);
    expect(logs.map((l) => [l.attempt, l.status, l.httpStatus])).toEqual([
      [1, 'RETRY', 429],
      [2, 'SENT', 200],
    ]);
  });
});

describe('MONITORING §17 test 7: Telegram answers 403', () => {
  it('marks the connection BLOCKED, stops retrying and skips later alerts', async () => {
    const { deps, logs, blocked, events, job } = setup({
      send: () =>
        Promise.reject(
          new TelegramApiError('sendMessage', 403, 'Forbidden: bot was blocked by the user'),
        ),
      events: [context(), context({ eventId: 'e2' })],
    });
    expect(await deliverTelegram(deps, job(), 1)).toEqual({ status: 'blocked' });
    expect(blocked).toEqual([CHAT]);
    expect(logs).toEqual([expect.objectContaining({ status: 'FAILED', httpStatus: 403 })]);
    expect(events.get('e2')?.telegram?.status).toBe('BLOCKED');
    // The next alert is not even tried.
    expect(await deliverTelegram(deps, job('e2'), 1)).toEqual({ status: 'skipped' });
    expect(logs.at(-1)).toMatchObject({ status: 'SKIPPED', error: 'connection_blocked' });
  });
});

describe('failures', () => {
  const failing = (error: TelegramApiError) => setup({ send: () => Promise.reject(error) });

  it('does not retry a 400 and logs it', async () => {
    const { deps, logs, job } = failing(new TelegramApiError('sendMessage', 400, 'chat not found'));
    expect(await deliverTelegram(deps, job(), 1)).toEqual({ status: 'failed' });
    expect(logs).toEqual([expect.objectContaining({ status: 'FAILED', httpStatus: 400 })]);
  });

  it('retries a server error on the schedule: 5 s, 30 s, 2 min, 10 min', async () => {
    const { deps, job } = failing(new TelegramApiError('sendMessage', 502, 'bad gateway'));
    const delays: number[] = [];
    for (let attempt = 1; attempt < MAX_DELIVERY_ATTEMPTS; attempt += 1) {
      const outcome = await deliverTelegram(deps, job(), attempt);
      if (outcome.status === 'retry') delays.push(outcome.delayMs);
    }
    expect(delays).toEqual([5_000, 30_000, 120_000, 600_000]);
  });

  it('gives up after the last attempt and says so in the log', async () => {
    const { deps, logs, job } = failing(new TelegramApiError('sendMessage', 502, 'bad gateway'));
    expect(await deliverTelegram(deps, job(), MAX_DELIVERY_ATTEMPTS)).toEqual({ status: 'failed' });
    expect(logs.at(-1)).toMatchObject({ status: 'FAILED', attempt: MAX_DELIVERY_ATTEMPTS });
  });

  it('retries when Telegram cannot be reached at all', async () => {
    const { deps, logs, job } = failing(
      new TelegramApiError('sendMessage', 0, 'could not reach Telegram'),
    );
    expect(await deliverTelegram(deps, job(), 1)).toEqual({ status: 'retry', delayMs: 5_000 });
    expect(logs[0]).toMatchObject({ status: 'RETRY', httpStatus: 0 });
  });

  it('retries on an error it did not expect, and does not log message text', async () => {
    const { deps, logs, job } = setup({
      send: () => Promise.reject(new Error('secret message body')),
    });
    expect(await deliverTelegram(deps, job(), 1)).toEqual({ status: 'retry', delayMs: 5_000 });
    expect(JSON.stringify(logs)).not.toContain('secret message body');
  });
});

describe('who gets a message', () => {
  const skipped = async (overrides: Partial<DeliveryContext>) => {
    const s = setup({ events: [context(overrides)] });
    const outcome = await deliverTelegram(s.deps, s.job(), 1);
    return { outcome, ...s };
  };

  it('sends a normal alert once, with a log row', async () => {
    const s = setup();
    expect(await deliverTelegram(s.deps, s.job(), 1)).toEqual({ status: 'sent' });
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0]).toContain('🟠 <b>HIGH</b>');
    expect(s.gate).toHaveBeenCalledWith(CHAT);
    expect(s.logs).toEqual([
      expect.objectContaining({ status: 'SENT', kind: 'ALERT', attempt: 1 }),
    ]);
  });

  it('does nothing for an event that is gone', async () => {
    const s = setup();
    expect(await deliverTelegram(s.deps, s.job('missing'), 1)).toEqual({ status: 'skipped' });
    expect(s.logs).toEqual([]);
  });

  it('does not send the same alert twice', async () => {
    const s = setup();
    await deliverTelegram(s.deps, s.job(), 1);
    expect(await deliverTelegram(s.deps, s.job(), 1)).toEqual({ status: 'skipped' });
    expect(s.messages).toHaveLength(1);
  });

  it('skips and logs why, for each reason', async () => {
    const cases: [Partial<DeliveryContext>, string][] = [
      [{ telegram: null }, 'telegram_not_connected'],
      [{ telegram: { chatId: CHAT, status: 'PAUSED' } }, 'connection_paused'],
      [{ telegramEnabled: false }, 'telegram_off_for_this_alert'],
      [{ severity: 'warning' }, 'below_minimum_severity'],
      [{ state: 'ACKNOWLEDGED' }, 'event_not_open'],
      [{ state: 'SUPERSEDED' }, 'event_not_open'],
    ];
    for (const [overrides, reason] of cases) {
      const { outcome, logs, messages } = await skipped(overrides);
      expect(outcome, reason).toEqual({ status: 'skipped' });
      expect(logs, reason).toEqual([expect.objectContaining({ status: 'SKIPPED', error: reason })]);
      expect(messages, reason).toEqual([]);
    }
  });

  it('follows the minimum severity the user chose', async () => {
    const s = setup({ events: [context({ severity: 'warning', minSeverity: 'warning' })] });
    expect(await deliverTelegram(s.deps, s.job(), 1)).toEqual({ status: 'sent' });
  });

  it('labels a simulated event', async () => {
    const s = setup({ events: [context({ isSimulated: true })] });
    await deliverTelegram(s.deps, s.job(), 1);
    expect(s.messages[0]?.startsWith('[SIMULATION] ')).toBe(true);
  });
});

describe('a burst of alerts to one user', () => {
  const warnings = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      context({ eventId: `w${String(i)}`, severity: 'warning', minSeverity: 'warning' }),
    );

  it('15 warnings give at most 10 messages and one digest', async () => {
    const s = setup({ events: warnings(15) });
    for (let i = 0; i < 15; i += 1) await deliverTelegram(s.deps, s.job(`w${String(i)}`), 1);
    expect(s.messages).toHaveLength(10);
    expect(s.logs.filter((l) => l.status === 'SKIPPED' && l.error === 'throttled')).toHaveLength(5);
    // One digest was queued, for after the window.
    expect(s.digests).toEqual([{ userId: 'u1', delayMs: 601_000 }]);

    expect(await sendDigest(s.deps, { userId: 'u1' }, 1)).toEqual({ status: 'sent' });
    expect(s.messages).toHaveLength(11);
    expect(s.messages[10]).toContain('5 more alerts');
    expect(s.logs.at(-1)).toMatchObject({ kind: 'DIGEST', status: 'SENT', alertEventId: null });
  });

  it('never holds back a critical event, however many came before', async () => {
    const s = setup({
      events: [
        ...warnings(12),
        context({ eventId: 'crit', severity: 'critical', minSeverity: 'warning' }),
      ],
    });
    for (let i = 0; i < 12; i += 1) await deliverTelegram(s.deps, s.job(`w${String(i)}`), 1);
    expect(s.messages).toHaveLength(10);
    expect(await deliverTelegram(s.deps, s.job('crit'), 1)).toEqual({ status: 'sent' });
    expect(s.messages).toHaveLength(11);
    expect(s.messages[10]).toContain('CRITICAL');
    // The digest counts the two warnings held back, not the critical event.
    await sendDigest(s.deps, { userId: 'u1' }, 1);
    expect(s.messages[11]).toContain('2 more alerts');
  });

  it('does not count a retry of the same alert against the limit again', async () => {
    const admit = vi.fn();
    const s = setup();
    s.deps.admit = (userId, critical) => {
      admit(userId, critical);
      return Promise.resolve({ send: true });
    };
    await deliverTelegram(s.deps, s.job(), 1);
    s.logs.length = 0;
    s.messages.length = 0;
    await deliverTelegram(s.deps, s.job(), 2);
    expect(admit).toHaveBeenCalledTimes(1);
  });
});

describe('sendDigest', () => {
  it('does nothing when nothing was held back', async () => {
    const s = setup();
    expect(await sendDigest(s.deps, { userId: 'u1' }, 1)).toEqual({ status: 'skipped' });
    expect(s.messages).toEqual([]);
  });

  it('keeps the count when sending fails, so the retry still knows it', async () => {
    let fail = true;
    const events = Array.from({ length: 12 }, (_, i) =>
      context({ eventId: `w${String(i)}`, severity: 'warning', minSeverity: 'warning' }),
    );
    const s = setup({
      events,
      send: (_chat, html) => {
        if (fail && html.includes('more alert')) {
          return Promise.reject(new TelegramApiError('sendMessage', 502, 'bad gateway'));
        }
        return Promise.resolve();
      },
    });
    for (let i = 0; i < 12; i += 1) await deliverTelegram(s.deps, s.job(`w${String(i)}`), 1);
    expect((await sendDigest(s.deps, { userId: 'u1' }, 1)).status).toBe('retry');
    fail = false;
    expect(await sendDigest(s.deps, { userId: 'u1' }, 2)).toEqual({ status: 'sent' });
    expect(await s.deps.digestCount('u1')).toBe(0);
  });

  it('is skipped and cleared when the connection is no longer active', async () => {
    const events = Array.from({ length: 12 }, (_, i) =>
      context({ eventId: `w${String(i)}`, severity: 'warning', minSeverity: 'warning' }),
    );
    const s = setup({ events });
    for (let i = 0; i < 12; i += 1) await deliverTelegram(s.deps, s.job(`w${String(i)}`), 1);
    for (const [id, e] of s.events) {
      s.events.set(id, { ...e, telegram: { chatId: CHAT, status: 'PAUSED' } });
    }
    expect(await sendDigest(s.deps, { userId: 'u1' }, 1)).toEqual({ status: 'skipped' });
    expect(s.logs.at(-1)).toMatchObject({
      kind: 'DIGEST',
      status: 'SKIPPED',
      error: 'connection_paused',
    });
    expect(await s.deps.digestCount('u1')).toBe(0);
  });
});

describe('resolution messages', () => {
  const resolved = (overrides: Partial<DeliveryContext> = {}) =>
    context({ state: 'RESOLVED', ...overrides });

  /** An alert that went out, then closed. */
  async function afterAlert(overrides: Partial<DeliveryContext> = {}) {
    const s = setup({ events: [context(overrides)] });
    await deliverTelegram(s.deps, s.job(), 1);
    s.events.set('e1', resolved(overrides));
    return s;
  }

  it('is sent for a high alert that reached Telegram', async () => {
    const s = await afterAlert();
    expect(await deliverTelegram(s.deps, s.job('e1', 'RESOLVED'), 1)).toEqual({ status: 'sent' });
    expect(s.messages.at(-1)).toContain('🟢 <b>UPDATE</b>');
    expect(s.logs.at(-1)).toMatchObject({ kind: 'RESOLVED', status: 'SENT' });
  });

  it('is sent for a critical alert too, and only once', async () => {
    const s = await afterAlert({ severity: 'critical' });
    await deliverTelegram(s.deps, s.job('e1', 'RESOLVED'), 1);
    expect(await deliverTelegram(s.deps, s.job('e1', 'RESOLVED'), 1)).toEqual({
      status: 'skipped',
    });
    expect(s.messages.filter((m) => m.includes('UPDATE'))).toHaveLength(1);
  });

  it('is not sent when the alert never reached Telegram', async () => {
    const s = setup({ events: [resolved()] });
    expect(await deliverTelegram(s.deps, s.job('e1', 'RESOLVED'), 1)).toEqual({
      status: 'skipped',
    });
    expect(s.logs.at(-1)).toMatchObject({ status: 'SKIPPED', error: 'alert_not_sent_to_telegram' });
    expect(s.messages).toEqual([]);
  });

  it('is not sent for a warning, even one that was delivered', async () => {
    const s = await afterAlert({ severity: 'warning', minSeverity: 'warning' });
    expect(s.messages).toHaveLength(1);
    expect(await deliverTelegram(s.deps, s.job('e1', 'RESOLVED'), 1)).toEqual({
      status: 'skipped',
    });
    expect(s.logs.at(-1)).toMatchObject({ error: 'below_high_severity' });
    expect(s.messages).toHaveLength(1);
  });

  it('waits for the event to actually be resolved', async () => {
    const s = await afterAlert();
    s.events.set('e1', context());
    expect(await deliverTelegram(s.deps, s.job('e1', 'RESOLVED'), 1)).toEqual({
      status: 'skipped',
    });
    expect(s.logs.at(-1)).toMatchObject({ error: 'event_not_resolved' });
  });

  it('is not held back by the throttle', async () => {
    const admit = vi.fn(() => Promise.resolve({ send: false as const, digestInMs: null }));
    const s = await afterAlert();
    s.deps.admit = admit;
    expect(await deliverTelegram(s.deps, s.job('e1', 'RESOLVED'), 1)).toEqual({ status: 'sent' });
    expect(admit).not.toHaveBeenCalled();
  });
});
