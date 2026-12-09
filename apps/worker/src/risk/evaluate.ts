import type { RiskChange, RuleStep, StoredRuleState } from '@degenguard/database';
import { buildObservationSet, type Sources } from '@degenguard/market-data';
import {
  assessToken,
  CLEAR,
  detectRules,
  stepRule,
  type Action,
  type RuleState,
} from '@degenguard/risk-engine';
import type { FlagCode } from '@degenguard/shared';
import { evaluateJobSchema } from '@degenguard/validation';

export type EvaluateDeps = {
  readSources: (mint: string) => Promise<Sources | null>;
  readHistory: (mint: string) => Promise<Sources['liquidityHistory']>;
  readToken: (
    mint: string,
  ) => Promise<{ id: string; isSimulated: boolean; tier: number | null } | null>;
  readRuleStates: (tokenId: string) => Promise<Map<string, StoredRuleState>>;
  readSnapshotRefs: (tokenId: string) => Promise<Record<string, unknown>>;
  saveStep: (step: RuleStep) => Promise<RiskChange | null>;
  /** Asks for a confirmation fetch about 20 s from now. */
  enqueueConfirm: (mint: string) => Promise<unknown>;
  enqueueFanout: (change: RiskChange) => Promise<unknown>;
  now: () => Date;
};

export type EvaluateOutcome =
  | { status: 'skipped'; reason: 'no_sources' | 'unknown_token' | 'unsupported' }
  | { status: 'done'; opened: number; escalated: number; resolved: number; candidates: number };

const changeOf = (actions: Action[]): RuleStep['change'] => {
  for (const kind of ['open', 'escalate', 'resolve', 'update'] as const) {
    if (actions.some((a) => a.kind === kind)) return kind;
  }
  return null;
};

const asState = (stored: StoredRuleState | undefined): RuleState =>
  stored
    ? {
        state: stored.state,
        severity: stored.severity,
        clearStreak: stored.clearStreak,
        memo: stored.memo,
      }
    : CLEAR;

/** Runs every system risk rule once and moves each rule's state (MONITORING §7). */
export async function evaluateRisk(deps: EvaluateDeps, data: unknown): Promise<EvaluateOutcome> {
  const { mint, confirming } = evaluateJobSchema.parse(data);
  const token = await deps.readToken(mint);
  if (!token) return { status: 'skipped', reason: 'unknown_token' };
  const sources = await deps.readSources(mint);
  if (!sources) return { status: 'skipped', reason: 'no_sources' };

  const now = deps.now();
  // The stored history includes what was just persisted; the cached copy may be old.
  sources.liquidityHistory = await deps.readHistory(mint);
  const set = buildObservationSet(mint, sources, now);
  if (!set) return { status: 'skipped', reason: 'unsupported' };

  const assessment = assessToken(set, sources.exit.sizeUsd);
  const criticalFlags = assessment.flags
    .filter((f) => f.severity === 'critical')
    .map((f) => f.code);
  const states = await deps.readRuleStates(token.id);
  const tier = token.tier === 1 || token.tier === 2 || token.tier === 3 ? token.tier : null;

  const detections = detectRules({
    set,
    now,
    tier,
    criticalFlags: criticalFlags satisfies FlagCode[],
    safety: {
      value: assessment.safety.value,
      confidence: assessment.safety.confidence.label,
    },
    memos: Object.fromEntries(
      [...states].flatMap(([rule, state]) => (state.memo ? [[rule, state.memo]] : [])),
    ),
  });

  const snapshotRefs = await deps.readSnapshotRefs(token.id);
  const totals = { opened: 0, escalated: 0, resolved: 0, candidates: 0 };
  let confirmAsked = false;

  for (const detection of detections) {
    const before = asState(states.get(detection.rule));
    const { next, actions } = stepRule(before, detection, confirming);
    const change = changeOf(actions);
    const saved = await deps.saveStep({
      tokenId: token.id,
      ruleCode: detection.rule,
      next,
      change,
      severity: detection.severity,
      evidence: detection.evidence,
      snapshotRefs,
      isSimulated: token.isSimulated || set.isSimulated,
      now,
    });
    if (saved) {
      await deps.enqueueFanout(saved);
      if (saved.kind === 'opened') totals.opened += 1;
      if (saved.kind === 'escalated') totals.escalated += 1;
      if (saved.kind === 'resolved') totals.resolved += 1;
    }
    if (next.state === 'candidate') totals.candidates += 1;
    if (!confirmAsked && actions.some((a) => a.kind === 'confirm')) {
      confirmAsked = true;
      await deps.enqueueConfirm(mint);
    }
  }
  return { status: 'done', ...totals };
}
