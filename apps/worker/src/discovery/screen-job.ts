import type { LifecycleRow } from '@degenguard/database';
import { DISCOVERY, type GovernorMode, type ScreenReason } from '@degenguard/shared';
import { governorPolicy } from '@degenguard/market-data';

import { lifecycleStep, screenCandidate } from './screen.js';

/** What the job needs from an analysis; the real AnalysisOutcome has more. */
type Score = { value: number | null; confidence: { label: string } };
export type Analyzed = { scores: { entry: Score; safety: Score }; flags: { code: string }[] };
export type AnalyzeResult =
  | { outcome: 'ok'; analysis: Analyzed }
  | { outcome: 'not_supported' | 'unavailable' | 'budget_exhausted' };

type CandidateRow = {
  id: string;
  state: 'DISCOVERED' | 'REJECTED' | 'QUALIFIED' | 'ANALYZED' | 'PUBLISHED' | 'EXPIRED';
  liquidityUsd: { toString: () => string } | null;
  volume24hUsd: { toString: () => string } | null;
  poolCreatedAt: Date | null;
  token: { mint: string };
};

export type ScreenDeps = {
  readCandidate: (id: string) => Promise<CandidateRow | null>;
  setState: (
    id: string,
    state: 'REJECTED' | 'QUALIFIED' | 'ANALYZED' | 'PUBLISHED',
    reasons: ScreenReason[],
    now: Date,
  ) => Promise<unknown>;
  governorMode: () => Promise<GovernorMode>;
  dailyCap: () => Promise<number>;
  claimSlot: (id: string, cap: number, now: Date) => Promise<boolean>;
  releaseSlot: (id: string) => Promise<unknown>;
  analyze: (mint: string) => Promise<AnalyzeResult>;
  now: () => Date;
};

export type ScreenOutcome =
  | { status: 'skipped'; reason: 'unknown_candidate' | 'already_analyzed' }
  | { status: 'rejected'; reasons: ScreenReason[] }
  | { status: 'qualified'; analysis: 'paused' | 'cap_reached' | 'failed' }
  | { status: 'analyzed' | 'published' };

const number = (value: { toString: () => string } | null) =>
  value === null ? null : Number(value.toString());

const CONFIDENT = new Set(['medium', 'high']);

/**
 * Publish rules (FR-DISC-03): Entry and Safety both have a value, and both are at least
 * medium confidence. The feed's critical-risk filter is separate and applies on read.
 */
export function shouldPublish(analysis: Analyzed): boolean {
  const { entry, safety } = analysis.scores;
  return (
    entry.value !== null &&
    safety.value !== null &&
    CONFIDENT.has(entry.confidence.label) &&
    CONFIDENT.has(safety.confidence.label)
  );
}

/**
 * `screen-candidate` (FR-DISC-02, FR-DISC-03): screens a candidate, and when it qualifies and
 * today's cap and the credit governor allow, analyzes it and publishes it if the rules are met.
 */
export async function screenCandidateJob(
  deps: ScreenDeps,
  data: { candidateId: string },
): Promise<ScreenOutcome> {
  const candidate = await deps.readCandidate(data.candidateId);
  if (!candidate) return { status: 'skipped', reason: 'unknown_candidate' };
  if (candidate.state === 'ANALYZED' || candidate.state === 'PUBLISHED') {
    return { status: 'skipped', reason: 'already_analyzed' };
  }

  const now = deps.now();
  const screen = screenCandidate(
    {
      liquidityUsd: number(candidate.liquidityUsd),
      volume24hUsd: number(candidate.volume24hUsd),
      poolCreatedAt: candidate.poolCreatedAt,
    },
    now,
  );
  if (!screen.qualified) {
    await deps.setState(candidate.id, 'REJECTED', screen.reasons, now);
    return { status: 'rejected', reasons: screen.reasons };
  }
  await deps.setState(candidate.id, 'QUALIFIED', [], now);

  if (!governorPolicy(await deps.governorMode()).analyzeNewCandidates) {
    return { status: 'qualified', analysis: 'paused' };
  }
  if (!(await deps.claimSlot(candidate.id, await deps.dailyCap(), now))) {
    return { status: 'qualified', analysis: 'cap_reached' };
  }

  const outcome = await deps.analyze(candidate.token.mint);
  if (outcome.outcome === 'not_supported') {
    // The slot stays used: the provider was asked.
    await deps.setState(candidate.id, 'REJECTED', ['NOT_SUPPORTED'], deps.now());
    return { status: 'rejected', reasons: ['NOT_SUPPORTED'] };
  }
  if (outcome.outcome !== 'ok') {
    // The analysis did not happen, so the slot goes back and a later sweep tries again.
    await deps.releaseSlot(candidate.id);
    return { status: 'qualified', analysis: 'failed' };
  }

  if (outcome.analysis.flags.some((flag) => flag.code === 'HONEYPOT')) {
    await deps.setState(candidate.id, 'REJECTED', ['HONEYPOT'], deps.now());
    return { status: 'rejected', reasons: ['HONEYPOT'] };
  }
  const state = shouldPublish(outcome.analysis) ? 'PUBLISHED' : 'ANALYZED';
  await deps.setState(candidate.id, state, [], deps.now());
  return { status: state === 'PUBLISHED' ? 'published' : 'analyzed' };
}

export type ExpireDeps = {
  readRows: () => Promise<LifecycleRow[]>;
  setFailing: (id: string, since: Date | null) => Promise<unknown>;
  expire: (id: string, now: Date) => Promise<unknown>;
  now: () => Date;
};

const HOUR_MS = 3_600_000;

/**
 * `expire-candidates` (FR-DISC-04): a candidate whose figures fail the screen for six hours
 * expires. Figures older than six hours count as failing: unknown is not a pass.
 */
export async function expireCandidatesJob(deps: ExpireDeps) {
  const now = deps.now();
  let expired = 0;
  let failing = 0;
  for (const row of await deps.readRows()) {
    const fresh = now.getTime() - row.observedAt.getTime() < DISCOVERY.expireAfterHours * HOUR_MS;
    const passing =
      fresh &&
      screenCandidate(
        {
          liquidityUsd: row.liquidityUsd === null ? null : Number(row.liquidityUsd),
          volume24hUsd: row.volume24hUsd === null ? null : Number(row.volume24hUsd),
          poolCreatedAt: row.poolCreatedAt,
        },
        now,
      ).qualified;
    const step = lifecycleStep({ ...row, passing }, now);
    if (step.action === 'expire') {
      await deps.expire(row.id, now);
      expired += 1;
    } else if (step.action === 'failing') {
      await deps.setFailing(row.id, step.since);
      failing += 1;
    } else if (step.action === 'recovered') {
      await deps.setFailing(row.id, null);
    }
  }
  return { expired, failing };
}
