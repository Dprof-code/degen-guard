// The config is a transcription of SCORING §4.1; this reads the doc so a typo cannot hide.
import { readFileSync } from 'node:fs';

import { logRamp, pw, type Point } from '@degenguard/indicators';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { v1 } from './2026.12-v1.js';

const doc = readFileSync(
  new URL('../../../../docs/SCORING_METHODOLOGY.md', import.meta.url),
  'utf8',
);
const entrySection = doc.slice(doc.indexOf('### 4.1'), doc.indexOf('### 4.2'));

const number = (text: string) => Number(text.replaceAll(',', ''));
const documentedTables = [...entrySection.matchAll(/pw: ((?:\(-?[\d.]+,-?[\d.]+\) ?)+)/g)].map(
  (match) =>
    [...(match[1] ?? '').matchAll(/\((-?[\d.]+),(-?[\d.]+)\)/g)].map((point): Point => [
      Number(point[1]),
      Number(point[2]),
    ]),
);
const documentedRamps = [...entrySection.matchAll(/logRamp\(([\d,]+) → ([\d,]+)\)/g)].map((m) => [
  number(m[1] ?? ''),
  number(m[2] ?? ''),
]);

type Input = { weight: number; pw?: readonly Point[]; logRamp?: readonly [number, number] };
type FactorConfig = { name: string; weight: number; inputs: Record<string, Input> };

const factors = Object.entries<FactorConfig>(v1.entry);
const inputs = factors.flatMap(([, factor]) => Object.entries(factor.inputs));
const tables = inputs.flatMap(([key, input]) => (input.pw ? [{ key, points: input.pw }] : []));
const ramps = inputs.flatMap(([, input]) => (input.logRamp ? [[...input.logRamp]] : []));

describe('Entry config against SCORING §4.1', () => {
  it('has the documented breakpoint tables', () => {
    expect(documentedTables).toHaveLength(12);
    expect(tables.map((t) => t.points)).toEqual(documentedTables);
  });

  it('has the documented log ramps', () => {
    expect(ramps).toEqual(documentedRamps);
  });

  it('has the documented factor and sub-indicator weights', () => {
    expect(factors.map(([code, f]) => [code, f.name, f.weight])).toEqual(
      [...entrySection.matchAll(/\*\*(E\d) ([^*]+)\*\* \| (\d+)/g)].map((m) => [
        m[1],
        m[2],
        Number(m[3]),
      ]),
    );
    const weights = entrySection
      .split('\n')
      .filter((line) => line.startsWith('|') && /pw:|logRamp|→ 100/.test(line))
      .map((line) => Number(line.split('|').at(-3)?.trim()));
    expect(inputs.map(([, input]) => input.weight)).toEqual(weights);
  });

  it.each(factors)('weights the inputs of %s to 1', (_, factor) => {
    const total = Object.values(factor.inputs).reduce((sum, input) => sum + input.weight, 0);
    expect(total).toBeCloseTo(1, 10);
  });
});

describe.each(tables)('$key breakpoints', ({ points }) => {
  it('are sorted by input', () => {
    const xs = points.map(([x]) => x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });

  it('score each breakpoint, each midpoint and beyond both ends', () => {
    points.forEach(([x1, y1], i) => {
      expect(pw(x1, points)).toBe(y1);
      const previous = points[i - 1];
      if (previous) {
        expect(pw((previous[0] + x1) / 2, points)).toBeCloseTo((previous[1] + y1) / 2, 8);
      }
    });
    const first = points[0] as Point;
    const last = points.at(-1) as Point;
    expect(pw(first[0] - 1_000, points)).toBe(first[1]);
    expect(pw(last[0] + 1_000, points)).toBe(last[1]);
  });
});

describe('liquidity', () => {
  it('never scores lower for being deeper', () => {
    const amount = fc.double({ min: 0, max: 1e12, noNaN: true });
    const ramp = v1.entry.E3.inputs.liquidityUsd.logRamp;
    fc.assert(
      fc.property(amount, amount, (a, b) => {
        const [less, more] = a < b ? [a, b] : [b, a];
        return (logRamp(more, ...ramp) ?? 0) >= (logRamp(less, ...ramp) ?? 0);
      }),
    );
  });
});
