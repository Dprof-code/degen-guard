import { riskMessage } from '@degenguard/alerts';
import type { AlertMessage, RiskChange } from '@degenguard/database';
import { RiskRuleCode } from '@degenguard/shared';
import { fanoutJobSchema } from '@degenguard/validation';

export type FanoutDeps = {
  readEvent: (id: string) => Promise<{
    ruleCode: string;
    evidence: Record<string, unknown>;
    symbol: string | null;
    isSimulated: boolean;
    state: string;
  } | null>;
  fanOut: (
    riskEventId: string,
    message: AlertMessage,
    now: Date,
  ) => Promise<{ created: number; superseded: number }>;
  resolve: (riskEventId: string) => Promise<number>;
  now: () => Date;
};

export const fanoutJobId = (change: RiskChange) =>
  `fanout-risk-event-${change.riskEventId}-${change.kind}`;

/** Turns a risk event into one alert event per interested user (MONITORING §7, §9). */
export async function fanoutRiskEvent(deps: FanoutDeps, data: unknown) {
  const { riskEventId, kind } = fanoutJobSchema.parse(data);
  if (kind === 'resolved') return { resolved: await deps.resolve(riskEventId) };

  const event = await deps.readEvent(riskEventId);
  const rule = RiskRuleCode.find((code) => code === event?.ruleCode);
  if (!event || !rule || event.state !== 'active') return { created: 0, superseded: 0 };
  const message = riskMessage(rule, event.evidence, event.symbol, event.isSimulated);
  return deps.fanOut(riskEventId, message, deps.now());
}
