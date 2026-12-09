import { describe, expect, it } from 'vitest';

import { changePct, maxDrawdownPct, type Sample } from './series.js';

const HOUR = 3_600_000;
const NOW = '2026-12-09T12:00:00.000Z';
const ago = (minutes: number, value: number | null): Sample => ({
  at: new Date(Date.parse(NOW) - minutes * 60_000).toISOString(),
  value,
});

describe('changePct', () => {
  it('compares with the latest sample at least one window old', () => {
    const history = [ago(90, 50), ago(61, 100), ago(30, 400)];
    expect(changePct(history, 75, NOW, HOUR)).toBe(-25);
  });

  it('accepts a sample exactly one or two windows old', () => {
    expect(changePct([ago(60, 100)], 110, NOW, HOUR)).toBe(10);
    expect(changePct([ago(120, 100)], 110, NOW, HOUR)).toBe(10);
  });

  it('does not stretch: history that is too young or too old gives null', () => {
    expect(changePct([ago(59, 100)], 110, NOW, HOUR)).toBeNull();
    expect(changePct([ago(121, 100)], 110, NOW, HOUR)).toBeNull();
  });

  it('is null without a current value, a history or a positive base', () => {
    expect(changePct([ago(60, 100)], null, NOW, HOUR)).toBeNull();
    expect(changePct(null, 110, NOW, HOUR)).toBeNull();
    expect(changePct([ago(60, null)], 110, NOW, HOUR)).toBeNull();
    expect(changePct([ago(60, 0)], 110, NOW, HOUR)).toBeNull();
  });
});

describe('maxDrawdownPct', () => {
  const options = { windowMs: 6 * HOUR, minSpanMs: HOUR };

  it('is the worst fall from an earlier peak, even after a recovery', () => {
    const samples = [ago(180, 100), ago(120, 200), ago(60, 120), ago(0, 220)];
    expect(maxDrawdownPct(samples, NOW, options)).toBe(40);
  });

  it('is 0 when the value only rose', () => {
    expect(maxDrawdownPct([ago(60, 100), ago(0, 150)], NOW, options)).toBe(0);
  });

  it('ignores samples outside the window', () => {
    const samples = [ago(400, 1_000), ago(60, 100), ago(0, 100)];
    expect(maxDrawdownPct(samples, NOW, options)).toBe(0);
  });

  it('is null until the history spans the minimum', () => {
    expect(maxDrawdownPct([ago(59, 100), ago(0, 50)], NOW, options)).toBeNull();
    expect(maxDrawdownPct([ago(0, 100)], NOW, options)).toBeNull();
    expect(maxDrawdownPct(null, NOW, options)).toBeNull();
    expect(maxDrawdownPct([ago(60, 0), ago(0, 0)], NOW, options)).toBeNull();
  });
});
