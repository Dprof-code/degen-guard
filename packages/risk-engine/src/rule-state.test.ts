import type { Severity } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { CLEAR, stepRule, type RuleState } from './rule-state.js';
import type { Confirmation, Detection } from './rules.js';

const detect = (
  firing: boolean | null,
  confirmation: Confirmation = 'fetch',
  severity: Severity = 'high',
): Detection => ({ rule: 'R_LIQ_DROP_FAST', firing, severity, confirmation, evidence: {} });

describe('stepRule', () => {
  it('a one-snapshot blip that recovers leaves no event', () => {
    const first = stepRule(CLEAR, detect(true), false);
    expect(first.next.state).toBe('candidate');
    expect(first.actions).toEqual([{ kind: 'confirm' }]);
    const second = stepRule(first.next, detect(false), true);
    expect(second.next.state).toBe('clear');
    expect(second.actions).toEqual([]);
  });

  it('a sustained drop opens one event when the confirmation fetch agrees', () => {
    const first = stepRule(CLEAR, detect(true, 'fetch', 'critical'), false);
    const waiting = stepRule(first.next, detect(true, 'fetch', 'critical'), false);
    expect(waiting.next.state).toBe('candidate');
    expect(waiting.actions).toEqual([]);
    const confirmed = stepRule(waiting.next, detect(true, 'fetch', 'critical'), true);
    expect(confirmed.next).toMatchObject({ state: 'active', severity: 'critical' });
    expect(confirmed.actions).toEqual([{ kind: 'open', severity: 'critical' }]);
  });

  it('opens at once for a rule that needs no confirmation', () => {
    const { next, actions } = stepRule(CLEAR, detect(true, 'none', 'warning'), false);
    expect(next.state).toBe('active');
    expect(actions).toEqual([{ kind: 'open', severity: 'warning' }]);
  });

  it('confirms a consecutive rule on the second firing evaluation', () => {
    const first = stepRule(CLEAR, detect(true, 'consecutive'), false);
    expect(first).toMatchObject({ next: { state: 'candidate' }, actions: [] });
    expect(stepRule(first.next, detect(true, 'consecutive'), false).next.state).toBe('active');
  });

  it('updates an active event and escalates only when severity rises', () => {
    const active: RuleState = { state: 'active', severity: 'high', clearStreak: 1, memo: null };
    const same = stepRule(active, detect(true, 'fetch', 'high'), false);
    expect(same.actions).toEqual([{ kind: 'update', severity: 'high' }]);
    expect(same.next.clearStreak).toBe(0);
    const worse = stepRule(active, detect(true, 'fetch', 'critical'), false);
    expect(worse.actions).toEqual([{ kind: 'escalate', severity: 'critical' }]);
    expect(worse.next.severity).toBe('critical');
    const lower = stepRule(
      { ...active, severity: 'critical' },
      detect(true, 'fetch', 'high'),
      false,
    );
    expect(lower.next.severity).toBe('critical');
  });

  it('resolves after two clear evaluations in a row', () => {
    const active: RuleState = { state: 'active', severity: 'high', clearStreak: 0, memo: null };
    const one = stepRule(active, detect(false), false);
    expect(one).toMatchObject({ next: { state: 'active', clearStreak: 1 }, actions: [] });
    const reset = stepRule(one.next, detect(true), false);
    expect(reset.next.clearStreak).toBe(0);
    const two = stepRule(stepRule(active, detect(false), false).next, detect(false), false);
    expect(two.next.state).toBe('clear');
    expect(two.actions).toEqual([{ kind: 'resolve' }]);
  });

  it('keeps its state when the inputs are missing, and updates only the memory', () => {
    const active: RuleState = { state: 'active', severity: 'high', clearStreak: 1, memo: { a: 1 } };
    const { next, actions } = stepRule(active, { ...detect(null), memo: { b: 2 } }, false);
    expect(next).toEqual({ ...active, memo: { b: 2 } });
    expect(actions).toEqual([]);
  });
});
