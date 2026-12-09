import type { AlertEventSource, TokenSource } from '@degenguard/database';
import type { InsightBody } from '@degenguard/validation';

export type StoredInsight = {
  body: InsightBody;
  origin: 'model' | 'fallback';
  model: string;
  promptVersion: string;
  createdAt: Date;
};

export type NewInsight = {
  subjectType: 'token' | 'alert_event';
  subjectId: string;
  model: string;
  promptVersion: string;
  evidenceHash: string;
  origin: 'model' | 'fallback';
  /** An explanation body, or an answer to a question. */
  body: object;
  inputTokens: number;
  outputTokens: number;
  isSimulated: boolean;
};

/** What the explain route needs from the database. */
export type InsightStore = {
  /** Null when the event is not this user's. */
  alertEventSource: (userId: string, eventId: string) => Promise<AlertEventSource | null>;
  /** Null when the token was never analyzed, or a score has no earlier reading to compare. */
  tokenSource: (
    mint: string,
    scoreKind?: 'entry' | 'safety' | 'exitability',
  ) => Promise<TokenSource | null>;
  find: (key: {
    subjectType: 'token' | 'alert_event';
    subjectId: string;
    evidenceHash: string;
    promptVersion: string;
  }) => Promise<StoredInsight | null>;
  save: (insight: NewInsight) => Promise<void>;
};
