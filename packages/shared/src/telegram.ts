// Telegram constants shared by the API (link and webhook) and the worker (bot).
// MONITORING §12, TDD §6.9.

/** How long a deep-link token works. */
export const LINK_TOKEN_TTL_S = 600;

/** Where a hashed link token is stored. The API's key-value store adds its own prefix. */
export const TELEGRAM_LINK_KEY_PREFIX = 'tg-link:';
export const TELEGRAM_LINK_REDIS_PREFIX = `degenguard:auth:${TELEGRAM_LINK_KEY_PREFIX}`;

/** Updates arrive on the notifications queue as this job (webhook mode). */
export const TELEGRAM_UPDATE_JOB = 'telegram-update';

/** MONITORING §12: /analyze is limited to this many a minute for each user. */
export const ANALYZE_COMMANDS_PER_MINUTE = 5;

/** The webhook header Telegram sends back with the secret we registered. */
export const TELEGRAM_SECRET_HEADER = 'x-telegram-bot-api-secret-token';

// Delivery of alerts to Telegram (MONITORING §9, §11.2)
export const DELIVER_TELEGRAM_JOB = 'deliver-telegram';
export const TELEGRAM_DIGEST_JOB = 'send-telegram-digest';

/** Waits before each retry: 5 s, 30 s, 2 min, 10 min. With the first try that is five attempts. */
export const TELEGRAM_RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000] as const;
export const MAX_DELIVERY_ATTEMPTS = TELEGRAM_RETRY_DELAYS_MS.length + 1;

/** At most this many messages to one user in each window; the rest of the non-critical ones are digested. */
export const THROTTLE_MAX_MESSAGES = 10;
export const THROTTLE_WINDOW_S = 600;

/** Bot API limits we keep under: 25 messages a second overall, one a second to one chat. */
export const TELEGRAM_GLOBAL_PER_SECOND = 25;
export const TELEGRAM_CHAT_PER_SECOND = 1;

export const DeliveryKind = ['ALERT', 'RESOLVED'] as const;
export type DeliveryKind = (typeof DeliveryKind)[number];

/** MONITORING §6: critical goes first, then high, then the rest. */
export const deliveryPriority = (severity: 'info' | 'warning' | 'high' | 'critical') =>
  severity === 'critical' ? 1 : severity === 'high' ? 2 : 3;
