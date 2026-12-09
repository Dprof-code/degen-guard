import { alertMessage, evaluateAlert, stepArming } from '@degenguard/alerts';
import type {
  AlertEvaluationResult,
  AlertEvaluationSave,
  EvaluableAlert,
} from '@degenguard/database';
import { buildObservationSet, type Sources } from '@degenguard/market-data';
import { assessToken } from '@degenguard/risk-engine';
import type { DeliveryKind, Severity, ThesisState } from '@degenguard/shared';
import { evaluateAlertsJobSchema } from '@degenguard/validation';

export type UserAlertDeps = {
  readSources: (mint: string) => Promise<Sources | null>;
  readHistory: (mint: string) => Promise<Sources['liquidityHistory']>;
  readToken: (
    mint: string,
  ) => Promise<{ id: string; symbol: string | null; isSimulated: boolean } | null>;
  readAlerts: (tokenId: string) => Promise<EvaluableAlert[]>;
  readThesisState: (mint: string, isSimulated: boolean) => Promise<ThesisState | null>;
  save: (save: AlertEvaluationSave) => Promise<AlertEvaluationResult>;
  /** Queues the Telegram message for an event, or for its resolution. */
  enqueueDelivery: (eventId: string, kind: DeliveryKind, severity: Severity) => Promise<unknown>;
  now: () => Date;
};

export type UserAlertOutcome =
  | { status: 'skipped'; reason: 'unknown_token' | 'no_sources' | 'unsupported' | 'no_alerts' }
  | { status: 'done'; evaluated: number; fired: number; resolved: number; unknown: number };

/** Evaluates every active user alert on a token against its latest observations (MONITORING §8). */
export async function evaluateUserAlerts(
  deps: UserAlertDeps,
  data: unknown,
): Promise<UserAlertOutcome> {
  const { mint } = evaluateAlertsJobSchema.parse(data);
  const token = await deps.readToken(mint);
  if (!token) return { status: 'skipped', reason: 'unknown_token' };
  const alerts = await deps.readAlerts(token.id);
  if (alerts.length === 0) return { status: 'skipped', reason: 'no_alerts' };
  const sources = await deps.readSources(mint);
  if (!sources) return { status: 'skipped', reason: 'no_sources' };

  const now = deps.now();
  sources.liquidityHistory = await deps.readHistory(mint);
  const set = buildObservationSet(mint, sources, now);
  if (!set) return { status: 'skipped', reason: 'unsupported' };

  const assessment = assessToken(set, sources.exit.sizeUsd);
  const inputs = {
    set,
    now,
    scores: {
      entry: assessment.entry.value,
      safety: assessment.safety.value,
      exitability: assessment.exitability.value,
    },
    thesisState: await deps.readThesisState(mint, set.isSimulated),
  };

  const totals = { evaluated: 0, fired: 0, resolved: 0, unknown: 0 };
  for (const alert of alerts) {
    const evaluation = evaluateAlert(alert.type, alert.params, inputs);
    const step = stepArming(
      { armed: alert.armed, epoch: alert.epoch, clearStreak: alert.clearStreak },
      evaluation,
      {
        now,
        lastFiredAt: alert.lastFiredAt,
        cooldownMinutes: alert.cooldownMinutes,
        mode: alert.mode,
      },
    );
    const isSimulated = token.isSimulated || set.isSimulated;
    const message = step.fire
      ? alertMessage(alert.type, evaluation, token.symbol, isSimulated)
      : null;
    const observedAt = evaluation.evidence['observedAt'];
    const result = await deps.save({
      alertId: alert.id,
      tokenId: token.id,
      userId: alert.userId,
      mode: alert.mode,
      next: step.next,
      conditionValue: evaluation.value,
      skipped: step.skipped,
      fire: message
        ? {
            severity: evaluation.severity,
            title: message.title,
            plainSummary: message.plainSummary,
            suggestedAction: message.suggestedAction,
            evidence: evaluation.evidence,
            sourceObservedAt: typeof observedAt === 'string' ? new Date(observedAt) : null,
            isSimulated,
          }
        : null,
      resolve: step.resolve,
      now,
    });
    // After the save, so a message is only queued for an event that exists. A repeated job
    // queues the same delivery again, which the queue and the delivery both ignore.
    if (result.eventId) {
      await deps.enqueueDelivery(result.eventId, 'ALERT', evaluation.severity);
    }
    for (const id of result.resolvedIds) await deps.enqueueDelivery(id, 'RESOLVED', 'high');
    totals.evaluated += 1;
    if (step.skipped) totals.unknown += 1;
    if (result.eventId) totals.fired += 1;
    totals.resolved += result.resolved;
  }
  return { status: 'done', ...totals };
}
