import type { RiskChange, RuleStep, StoredRuleState } from '@degenguard/database';
import type { Sources } from '@degenguard/market-data';
import { describe, expect, it } from 'vitest';

import { mintOf, NOW, sourcesFor } from '../monitoring/test-support.js';
import { evaluateRisk, type EvaluateDeps } from './evaluate.js';

const MINT = mintOf('R');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

/** One pool whose reserve is `usd`, fetched just now. */
function withLiquidity(usd: string): Sources {
  const sources = sourcesFor(MINT, ['pool-1'], NOW);
  const entry = sources.pools.data[0];
  if (entry) entry.attributes.reserve_in_usd = usd;
  return sources;
}

function harness(initial: { sources: Sources; history: { at: string; liquidityUsd: string }[] }) {
  const current = { ...initial };
  const states = new Map<string, StoredRuleState>();
  const steps: RuleStep[] = [];
  const changes: RiskChange[] = [];
  const confirms: string[] = [];
  let counter = 0;
  const ids = new Map<string, string>();

  const deps: EvaluateDeps = {
    readSources: () => Promise.resolve(current.sources),
    readHistory: () => Promise.resolve(current.history),
    readToken: () => Promise.resolve({ id: 'token-1', isSimulated: false, tier: 2 }),
    readRuleStates: () => Promise.resolve(new Map(states)),
    readSnapshotRefs: () => Promise.resolve({ tokenSnapshotId: 'ts-1', poolSnapshotId: 'ps-1' }),
    saveStep: (step) => {
      steps.push(step);
      let result: RiskChange | null = null;
      let riskEventId = states.get(step.ruleCode)?.riskEventId ?? null;
      if (step.change === 'open') {
        counter += 1;
        riskEventId = `event-${String(counter)}`;
        ids.set(riskEventId, step.ruleCode);
        result = { riskEventId, kind: 'opened' };
      } else if (riskEventId && step.change === 'escalate') {
        result = { riskEventId, kind: 'escalated' };
      } else if (riskEventId && step.change === 'resolve') {
        result = { riskEventId, kind: 'resolved' };
        riskEventId = null;
      }
      states.set(step.ruleCode, { ...step.next, riskEventId });
      if (result) changes.push(result);
      return Promise.resolve(result);
    },
    enqueueConfirm: (mint) => Promise.resolve(confirms.push(mint)),
    enqueueFanout: () => Promise.resolve(),
    now: () => NOW,
  };
  return { deps, current, states, steps, changes, confirms, ids };
}

describe('evaluateRisk', () => {
  it('a one-snapshot liquidity blip that recovers creates no event', async () => {
    const h = harness({
      sources: withLiquidity('60000'),
      history: [{ at: minutesAgo(16), liquidityUsd: '100000' }],
    });
    const first = await evaluateRisk(h.deps, { mint: MINT });
    expect(first).toMatchObject({ status: 'done', opened: 0, candidates: 2 });
    expect(h.confirms).toEqual([MINT]);

    // The confirmation fetch finds liquidity back where it was.
    h.current.sources = withLiquidity('98000');
    const second = await evaluateRisk(h.deps, { mint: MINT, confirming: true });
    expect(second).toMatchObject({ status: 'done', opened: 0, candidates: 0 });
    expect(h.changes).toEqual([]);
    expect(h.states.get('R_LIQ_DROP_FAST')?.state).toBe('clear');
  });

  it('a sustained 46 % drop opens one critical event with evidence and snapshot IDs', async () => {
    const h = harness({
      sources: withLiquidity('54000'),
      history: [{ at: minutesAgo(16), liquidityUsd: '100000' }],
    });
    await evaluateRisk(h.deps, { mint: MINT });
    expect(h.changes).toEqual([]);

    const confirmed = await evaluateRisk(h.deps, { mint: MINT, confirming: true });
    expect(confirmed).toMatchObject({ status: 'done' });
    const fast = h.steps.filter((s) => s.ruleCode === 'R_LIQ_DROP_FAST' && s.change === 'open');
    expect(fast).toHaveLength(1);
    expect(fast[0]).toMatchObject({
      severity: 'critical',
      snapshotRefs: { tokenSnapshotId: 'ts-1', poolSnapshotId: 'ps-1' },
    });
    expect(fast[0]?.evidence).toMatchObject({ before: 100000, after: 54000 });
    expect(h.states.get('R_LIQ_DROP_FAST')).toMatchObject({
      state: 'active',
      severity: 'critical',
    });
    const critical = h.steps.filter((s) => s.change === 'open' && s.severity === 'critical');
    expect(critical).toHaveLength(1);

    // Another evaluation of the same drop updates the event and opens nothing new.
    const again = await evaluateRisk(h.deps, { mint: MINT });
    expect(again).toMatchObject({ opened: 0, escalated: 0 });
    expect(
      h.steps.filter((s) => s.ruleCode === 'R_LIQ_DROP_FAST' && s.change === 'open'),
    ).toHaveLength(1);
  });

  it('resolves after two clear evaluations', async () => {
    const h = harness({
      sources: withLiquidity('54000'),
      history: [{ at: minutesAgo(16), liquidityUsd: '100000' }],
    });
    await evaluateRisk(h.deps, { mint: MINT });
    await evaluateRisk(h.deps, { mint: MINT, confirming: true });
    h.current.sources = withLiquidity('100000');
    const one = await evaluateRisk(h.deps, { mint: MINT });
    expect(one).toMatchObject({ resolved: 0 });
    const two = await evaluateRisk(h.deps, { mint: MINT });
    expect(two).toMatchObject({ status: 'done' });
    expect(h.changes.filter((c) => c.kind === 'resolved').length).toBeGreaterThanOrEqual(1);
    expect(h.states.get('R_LIQ_DROP_FAST')?.state).toBe('clear');
  });

  it('skips a token it does not know and a token with nothing cached', async () => {
    const h = harness({ sources: withLiquidity('1000'), history: [] });
    expect(
      await evaluateRisk({ ...h.deps, readToken: () => Promise.resolve(null) }, { mint: MINT }),
    ).toEqual({
      status: 'skipped',
      reason: 'unknown_token',
    });
    expect(
      await evaluateRisk({ ...h.deps, readSources: () => Promise.resolve(null) }, { mint: MINT }),
    ).toEqual({
      status: 'skipped',
      reason: 'no_sources',
    });
  });

  it('asks for only one confirmation fetch however many rules become candidates', async () => {
    const h = harness({
      sources: withLiquidity('4000'),
      history: [{ at: minutesAgo(16), liquidityUsd: '9000' }],
    });
    await evaluateRisk(h.deps, { mint: MINT });
    expect(h.confirms).toHaveLength(1);
  });
});
