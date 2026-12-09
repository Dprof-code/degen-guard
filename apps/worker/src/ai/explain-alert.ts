import {
  alertEventPack,
  AiQuotaError,
  AiUnavailableError,
  evidenceHash,
  type EvidencePack,
  type Explained,
} from '@degenguard/ai';
import type { AlertEventSource } from '@degenguard/database';
import { PROMPT_VERSION } from '@degenguard/shared';
import { explainAlertJobSchema } from '@degenguard/validation';

export type ExplainAlertDeps = {
  readSource: (eventId: string) => Promise<AlertEventSource | null>;
  /** True when an answer for exactly this evidence is already stored. */
  hasInsight: (eventId: string, hash: string, promptVersion: string) => Promise<boolean>;
  /** Asks Claude (or falls back). Runs as the worker, so it counts toward the daily budget only. */
  explain: (pack: EvidencePack) => Promise<Explained>;
  save: (source: AlertEventSource, result: Explained) => Promise<unknown>;
  /** False when AI is switched off; nothing is asked and nothing is stored. */
  enabled: () => Promise<boolean>;
};

export type ExplainAlertOutcome =
  | { status: 'explained'; origin: 'model' | 'fallback' }
  | { status: 'cached' | 'missing' | 'disabled' | 'skipped' };

/**
 * `explain-alert`, after an alert event exists (MONITORING §13). It runs beside delivery, never
 * before it, and no outcome here changes the event: with AI off, over budget or down, the alert
 * is still on the web and in Telegram and the page says "Explanation unavailable" (FR-AI-05).
 */
export async function explainAlertJob(
  deps: ExplainAlertDeps,
  data: unknown,
): Promise<ExplainAlertOutcome> {
  const { alertEventId } = explainAlertJobSchema.parse(data);
  if (!(await deps.enabled())) return { status: 'disabled' };
  const source = await deps.readSource(alertEventId);
  if (!source) return { status: 'missing' };

  const pack = alertEventPack(source.input);
  if (await deps.hasInsight(alertEventId, evidenceHash(pack), PROMPT_VERSION.explain)) {
    return { status: 'cached' };
  }
  try {
    const result = await deps.explain(pack);
    await deps.save(source, result);
    return { status: 'explained', origin: result.origin };
  } catch (error) {
    // Over budget or provider down: the page asks again when someone opens it. Other errors retry.
    if (error instanceof AiQuotaError || error instanceof AiUnavailableError) {
      return { status: 'skipped' };
    }
    throw error;
  }
}
