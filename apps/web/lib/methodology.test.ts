import { v1 } from '@degenguard/scoring';
import { describe, expect, it } from 'vitest';

import { describeMethodology, inputName } from './methodology';

describe('describeMethodology', () => {
  const m = describeMethodology(v1);

  it('carries the version and every factor weight from the config', () => {
    expect(m.version).toBe(v1.version);
    const safety = m.scores.find((s) => s.kind === 'safety');
    expect(safety?.factors.map((f) => [f.code, f.weightPct])).toEqual(
      Object.entries(v1.safety).map(([code, f]) => [code, f.weight]),
    );
  });

  it('each score weighs 100 in total', () => {
    for (const score of m.scores) {
      expect(score.factors.reduce((sum, f) => sum + f.weightPct, 0)).toBe(100);
    }
  });

  it('follows the config: a changed weight or cap changes the page data', () => {
    const changed = {
      ...v1,
      safety: { ...v1.safety, S1: { ...v1.safety.S1, weight: 40 } },
      caps: { ...v1.caps, critical: { safety: 10, entry: 44 } },
    };
    const after = describeMethodology(changed);
    expect(after.scores.find((s) => s.kind === 'safety')?.factors[0]?.weightPct).toBe(40);
    expect(after.caps[0]?.effect).toContain('10 or less');
    expect(m.caps[0]?.effect).not.toContain('10 or less');
  });

  it('lists bands highest first with the labels people see', () => {
    expect(m.bands[0]).toMatchObject({ from: 80, labels: { safety: 'Few warning signs found' } });
    expect(m.bands.at(-1)?.from).toBe(0);
  });
});

describe('inputName', () => {
  it.each([
    ['priceChange.h1', 'Price change h1'],
    ['top10Share', 'Top10 share'],
    ['volumeAcceleration', 'Volume acceleration'],
  ])('%s -> %s', (key, expected) => {
    expect(inputName(key)).toBe(expected);
  });
});
