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
const number = (text: string) => Number(text.replaceAll(',', ''));

type Input = { weight: number; pw?: readonly Point[]; logRamp?: readonly [number, number] };
type FactorConfig = { name: string; weight: number; inputs: Record<string, Input> };

const sections = [
  { score: 'Entry', from: '### 4.1', to: '### 4.2', config: v1.entry, tableCount: 12 },
  {
    score: 'Safety',
    from: '### 4.2',
    to: 'Authority resolution',
    config: v1.safety,
    tableCount: 8,
  },
].map((section) => {
  const text = doc.slice(doc.indexOf(section.from), doc.indexOf(section.to));
  const factors = Object.entries<FactorConfig>(section.config);
  const inputs = factors.flatMap(([, factor]) => Object.entries(factor.inputs));
  return { ...section, text, factors, inputs };
});

describe.each(sections)('$score config against the document', (section) => {
  const { text, factors, inputs, tableCount } = section;
  const tables = inputs.flatMap(([, input]) => (input.pw ? [input.pw] : []));
  const ramps = inputs.flatMap(([, input]) => (input.logRamp ? [[...input.logRamp]] : []));

  it('has the documented breakpoint tables', () => {
    const documented = [...text.matchAll(/pw: ((?:\(-?[\d.]+,-?[\d.]+\) ?)+)/g)].map((match) =>
      [...(match[1] ?? '').matchAll(/\((-?[\d.]+),(-?[\d.]+)\)/g)].map((point): Point => [
        Number(point[1]),
        Number(point[2]),
      ]),
    );
    expect(documented).toHaveLength(tableCount);
    expect(tables).toEqual(documented);
  });

  it('has the documented log ramps', () => {
    const documented = [...text.matchAll(/logRamp\(([\d,]+) → ([\d,]+)\)/g)].map((m) => [
      number(m[1] ?? ''),
      number(m[2] ?? ''),
    ]);
    expect(ramps).toEqual(documented);
  });

  it('has the documented factor and sub-indicator weights', () => {
    expect(factors.map(([code, f]) => [code, f.name, f.weight])).toEqual(
      [...text.matchAll(/\*\*([ES]\d) ([^*]+)\*\* \| (\d+)/g)].map((m) => [
        m[1],
        m[2],
        Number(m[3]),
      ]),
    );
    const weights = text
      .split('\n')
      .filter((line) => line.startsWith('|') && /pw:|logRamp|→ \d/.test(line))
      .map((line) => Number(line.split('|').at(-3)?.trim()));
    expect(inputs.map(([, input]) => input.weight)).toEqual(weights);
  });

  it.each(factors)('weights the inputs of %s to 1', (_, factor) => {
    const total = Object.values(factor.inputs).reduce((sum, input) => sum + input.weight, 0);
    expect(total).toBeCloseTo(1, 10);
  });
});

const allTables = sections.flatMap(({ inputs }) =>
  inputs.flatMap(([key, input]) => (input.pw ? [{ key, points: input.pw }] : [])),
);

describe.each(allTables)('$key breakpoints', ({ points }) => {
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
    const ramps = [v1.entry.E3.inputs.liquidityUsd, v1.safety.S3.inputs.liquidityUsd];
    fc.assert(
      fc.property(amount, amount, (a, b) => {
        const [less, more] = a < b ? [a, b] : [b, a];
        return ramps.every(
          ({ logRamp: ramp }) => (logRamp(more, ...ramp) ?? 0) >= (logRamp(less, ...ramp) ?? 0),
        );
      }),
    );
  });
});
