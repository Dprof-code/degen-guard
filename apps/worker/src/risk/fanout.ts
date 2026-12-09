import { riskMessage } from '@degenguard/alerts';
import type { AlertMessage, RiskChange } from '@degenguard/database';
import { RiskRuleCode, type DeliveryKind, type Severity } from '@degenguard/shared';
import { fanoutJobSchema } from '@degenguard/validation';

export type FanoutDeps = {
  readEvent: (id: string) => Promise<{
    ruleCode: string;
    severity: Severity;
    evidence: Record<string, unknown>;
    symbol: string | null;
    isSimulated: boolean;
    state: string;
  } | null>;
  fanOut: (
    riskEventId: string,
    message: AlertMessage,
    now: Date,
  ) => Promise<{ created: number; superseded: number; eventIds: string[] }>;
  resolve: (riskEventId: string) => Promise<{ count: number; ids: string[] }>;
  /** Queues the Telegram message for an event, or for its resolution. */
  enqueueDelivery: (eventId: string, kind: DeliveryKind, severity: Severity) => Promise<unknown>;
  now: () => Date;
};

export const fanoutJobId = (change: RiskChange) =>
  `fanout-risk-event-${change.riskEventId}-${change.kind}`;

/** Turns a risk event into one alert event per interested user (MONITORING §7, §9). */
export async function fanoutRiskEvent(deps: FanoutDeps, data: unknown) {
  const { riskEventId, kind } = fanoutJobSchema.parse(data);
  if (kind === 'resolved') {
    const closed = await deps.resolve(riskEventId);
    for (const id of closed.ids) await deps.enqueueDelivery(id, 'RESOLVED', 'high');
    return { resolved: closed.count };
  }

  const event = await deps.readEvent(riskEventId);
  const rule = RiskRuleCode.find((code) => code === event?.ruleCode);
  if (!event || !rule || event.state !== 'active') return { created: 0, superseded: 0 };
  const message = riskMessage(rule, event.evidence, event.symbol, event.isSimulated);
  const result = await deps.fanOut(riskEventId, message, deps.now());
  for (const id of result.eventIds) await deps.enqueueDelivery(id, 'ALERT', event.severity);
  return { created: result.created, superseded: result.superseded };
}
