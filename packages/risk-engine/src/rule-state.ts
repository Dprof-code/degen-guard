import { RESOLVE_AFTER_CLEAR, type RiskEventState, type Severity } from '@degenguard/shared';

import type { Detection, Memo } from './rules.js';

export type RuleState = {
  state: Exclude<RiskEventState, 'resolved'>;
  severity: Severity | null;
  clearStreak: number;
  memo: Memo | null;
};

export const CLEAR: RuleState = { state: 'clear', severity: null, clearStreak: 0, memo: null };

export type Action =
  | { kind: 'open'; severity: Severity }
  | { kind: 'escalate'; severity: Severity }
  | { kind: 'update'; severity: Severity }
  | { kind: 'resolve' }
  | { kind: 'confirm' };

const order = ['info', 'warning', 'high', 'critical'] as const;
const higher = (a: Severity, b: Severity) => order.indexOf(a) > order.indexOf(b);

/**
 * One step of `clear → candidate → active → clear` (MONITORING §7).
 * `confirming` is true when the evaluation follows the confirmation fetch.
 */
export function stepRule(
  current: RuleState,
  detection: Detection,
  confirming: boolean,
): { next: RuleState; actions: Action[] } {
  const memo = detection.memo ?? current.memo;
  // Missing inputs change nothing but what the rule remembers.
  if (detection.firing === null) return { next: { ...current, memo }, actions: [] };

  if (detection.firing) {
    if (current.state === 'active') {
      const grew = current.severity !== null && higher(detection.severity, current.severity);
      return {
        next: {
          state: 'active',
          severity: grew ? detection.severity : current.severity,
          clearStreak: 0,
          memo,
        },
        actions: [{ kind: grew ? 'escalate' : 'update', severity: detection.severity }],
      };
    }
    const confirmed =
      detection.confirmation === 'none' ||
      (detection.confirmation === 'consecutive' && current.state === 'candidate') ||
      (detection.confirmation === 'fetch' && current.state === 'candidate' && confirming);
    if (confirmed) {
      return {
        next: { state: 'active', severity: detection.severity, clearStreak: 0, memo },
        actions: [{ kind: 'open', severity: detection.severity }],
      };
    }
    const first = current.state === 'clear';
    return {
      next: { state: 'candidate', severity: detection.severity, clearStreak: 0, memo },
      actions: first && detection.confirmation === 'fetch' ? [{ kind: 'confirm' }] : [],
    };
  }

  // Not firing: a candidate that does not hold was a blip and leaves no event.
  if (current.state === 'candidate') return { next: { ...CLEAR, memo }, actions: [] };
  if (current.state === 'active') {
    const clearStreak = current.clearStreak + 1;
    if (clearStreak >= RESOLVE_AFTER_CLEAR) {
      return { next: { ...CLEAR, memo }, actions: [{ kind: 'resolve' }] };
    }
    return { next: { ...current, clearStreak, memo }, actions: [] };
  }
  return { next: { ...CLEAR, memo }, actions: [] };
}
