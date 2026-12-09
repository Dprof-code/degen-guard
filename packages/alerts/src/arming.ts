// MONITORING §8.1 and §9: edge-triggering, re-arm and cooldown. Pure.
import { RESOLVE_AFTER_CLEAR, type AlertMode } from '@degenguard/shared';

import type { Evaluation } from './evaluate.js';

export type ArmState = { armed: boolean; epoch: number; clearStreak: number };

export type ArmStep = {
  next: ArmState;
  /** Create an alert event now. */
  fire: boolean;
  /** The condition has been false long enough to close open events. */
  resolve: boolean;
  /** The evaluation could not tell; only the evaluation time is recorded. */
  skipped: boolean;
};

/**
 * An event fires only on false → true while armed. After firing the alert is disarmed and
 * re-arms once the condition is false and the value has moved back by the margin; each re-arm
 * starts a new epoch. A fire inside the cooldown is held back and the alert stays armed.
 */
export function stepArming(
  state: ArmState,
  evaluation: Pick<Evaluation, 'outcome' | 'rearm'>,
  context: { now: Date; lastFiredAt: Date | null; cooldownMinutes: number; mode: AlertMode },
): ArmStep {
  if (evaluation.outcome === 'unknown') {
    return { next: state, fire: false, resolve: false, skipped: true };
  }

  if (evaluation.outcome === 'true') {
    const next = { ...state, clearStreak: 0 };
    if (!state.armed) return { next, fire: false, resolve: false, skipped: false };
    const cooling =
      context.lastFiredAt !== null &&
      context.now.getTime() - context.lastFiredAt.getTime() < context.cooldownMinutes * 60_000;
    if (cooling) return { next, fire: false, resolve: false, skipped: false };
    return { next: { ...next, armed: false }, fire: true, resolve: false, skipped: false };
  }

  const clearStreak = state.clearStreak + 1;
  const rearmed = !state.armed && evaluation.rearm;
  return {
    next: {
      armed: state.armed || rearmed,
      epoch: rearmed ? state.epoch + 1 : state.epoch,
      clearStreak,
    },
    fire: false,
    resolve: clearStreak >= RESOLVE_AFTER_CLEAR,
    skipped: false,
  };
}
