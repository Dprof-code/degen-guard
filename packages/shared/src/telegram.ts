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
