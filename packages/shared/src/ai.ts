// DG-AI settings (TDD §4.2 `ai.*`, DECISIONS D-4). Claude explains; it never decides.
export const AI = {
  /** `ai.enabled`: the kill switch default. */
  enabled: true,
  /** `ai.user_requests_per_hour`. */
  userRequestsPerHour: 10,
  /** TDD §6.12: guests may ask for a token explanation 3 times an hour per IP. */
  guestRequestsPerHour: 3,
  /** `ai.daily_token_budget`, input plus output tokens across all users. */
  dailyTokenBudget: 2_000_000,
  models: { explain: 'claude-haiku-5-5', ask: 'claude-sonnet-5-5' },
  /** MONITORING §11: explain-alert has a 20 s timeout. */
  timeoutMs: 20_000,
  maxOutputTokens: 700,
  questionMaxChars: 300,
} as const;

export const AiSubject = ['token', 'alert_event', 'score_change'] as const;
export type AiSubject = (typeof AiSubject)[number];

/** PRD §9 `market_insights.subject_type`. A score change is stored as a token insight. */
export const InsightSubjectType = ['token', 'alert_event', 'market'] as const;
export type InsightSubjectType = (typeof InsightSubjectType)[number];

export const PROMPT_VERSION = { explain: 'explain-v1', ask: 'ask-v1' } as const;
export const EXPLAIN_ALERT_JOB = 'explain-alert';
