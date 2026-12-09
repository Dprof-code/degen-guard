import { describe, expect, it } from 'vitest';

import { stepArming, type ArmState } from './arming.js';

const T0 = new Date('2026-12-09T12:00:00Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const armed: ArmState = { armed: true, epoch: 0, clearStreak: 0 };
const ctx = (now: Date, lastFiredAt: Date | null = null, cooldownMinutes = 30) => ({
  now,
  lastFiredAt,
  cooldownMinutes,
  mode: 'repeat' as const,
});
const yes = { outcome: 'true', rearm: false } as const;
const no = { outcome: 'false', rearm: true } as const;
const noButClose = { outcome: 'false', rearm: false } as const;
const unknown = { outcome: 'unknown', rearm: false } as const;

describe('stepArming', () => {
  it('fires once on false to true and disarms', () => {
    const first = stepArming(armed, yes, ctx(T0));
    expect(first).toMatchObject({ fire: true, next: { armed: false, epoch: 0 } });
    const second = stepArming(first.next, yes, ctx(at(1), T0));
    expect(second.fire).toBe(false);
  });

  it('re-arms only when the value has moved back, and then starts a new epoch', () => {
    const fired = stepArming(armed, yes, ctx(T0)).next;
    const near = stepArming(fired, noButClose, ctx(at(5), T0));
    expect(near.next).toMatchObject({ armed: false, epoch: 0 });
    const back = stepArming(near.next, no, ctx(at(6), T0));
    expect(back.next).toMatchObject({ armed: true, epoch: 1 });
  });

  it('holds a fire back inside the cooldown and keeps the alert armed', () => {
    const rearmed: ArmState = { armed: true, epoch: 1, clearStreak: 0 };
    const held = stepArming(rearmed, yes, ctx(at(10), T0, 30));
    expect(held).toMatchObject({ fire: false, next: { armed: true, epoch: 1 } });
    const later = stepArming(held.next, yes, ctx(at(31), T0, 30));
    expect(later.fire).toBe(true);
  });

  it('missing or stale data changes nothing', () => {
    const state: ArmState = { armed: false, epoch: 3, clearStreak: 1 };
    expect(stepArming(state, unknown, ctx(T0))).toEqual({
      next: state,
      fire: false,
      resolve: false,
      skipped: true,
    });
  });

  it('asks to resolve after two evaluations in a row where the condition is false', () => {
    const state: ArmState = { armed: false, epoch: 0, clearStreak: 0 };
    const one = stepArming(state, noButClose, ctx(T0));
    expect(one.resolve).toBe(false);
    const two = stepArming(one.next, noButClose, ctx(at(1)));
    expect(two.resolve).toBe(true);
  });

  it('a true evaluation resets the clear count', () => {
    const state: ArmState = { armed: false, epoch: 0, clearStreak: 1 };
    expect(stepArming(state, yes, ctx(T0)).next.clearStreak).toBe(0);
  });

  it('zero cooldown never holds a fire back', () => {
    expect(stepArming(armed, yes, ctx(T0, T0, 0)).fire).toBe(true);
  });
});
