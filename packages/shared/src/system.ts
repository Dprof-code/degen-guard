// MONITORING §6
export const QueueName = [
  'market-data',
  'token-analysis',
  'risk-monitoring',
  'alert-processing',
  'notifications',
  'discovery',
  'ai-insights',
  'maintenance',
] as const;
export type QueueName = (typeof QueueName)[number];

// Error catalogue with HTTP status: TDD §6.3
export const ERROR_STATUS = {
  ERR_UNAUTHENTICATED: 401,
  ERR_FORBIDDEN: 403,
  ERR_NOT_FOUND: 404,
  ERR_VALIDATION: 422,
  ERR_RATE_LIMITED: 429,
  ERR_INVALID_MINT: 422,
  ERR_TOKEN_NOT_SUPPORTED: 404,
  ERR_PROVIDER_UNAVAILABLE: 503,
  ERR_DATA_BUDGET_EXHAUSTED: 503,
  ERR_LIMIT_REACHED: 409,
  ERR_CONFLICT: 409,
  ERR_SIGNATURE_INVALID: 401,
  ERR_NONCE_EXPIRED: 401,
  ERR_CODE_INVALID: 401,
  ERR_TELEGRAM_HASH_INVALID: 401,
  ERR_IDENTITY_IN_USE: 409,
  ERR_LAST_IDENTITY: 409,
  ERR_WALLET_NOT_VERIFIED: 403,
  ERR_AI_UNAVAILABLE: 503,
  ERR_AI_QUOTA: 429,
  ERR_INTERNAL: 500,
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;
export const ErrorCode = Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]];

// Credit governor levels, in the order of the MONITORING §3.2 ladder.
export const GovernorMode = ['normal', 'slow', 'restricted', 'reduced'] as const;
export type GovernorMode = (typeof GovernorMode)[number];
export const GOVERNOR_MODE_KEY = 'degenguard:governor:mode';

// Worker heartbeat (dev plan 1.4, TDD §3.4)
export const HEARTBEAT_KEY = 'degenguard:worker:heartbeat';
export const HEARTBEAT_INTERVAL_MS = 15_000;
export const HEARTBEAT_STALE_S = 60;

/** Seconds since the stored heartbeat, or null when there is none. */
export function heartbeatAgeSeconds(stored: string | null, now: Date): number | null {
  const beatAt = stored === null ? Number.NaN : Date.parse(stored);
  if (Number.isNaN(beatAt)) return null;
  return Math.max(0, Math.round((now.getTime() - beatAt) / 1000));
}
