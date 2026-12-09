import { describe, expect, it } from 'vitest';

import { bySeverity, inputNames, maxSizeSentence } from './describe';

const exit = {
  positionSizeUsd: '500',
  estimatedLossPct: 1,
  estimatedReceiveUsd: '495.00',
  maxSizeForLossPct3: '2000',
  method: 'jupiter_quote' as const,
  observedAt: '2026-12-09T12:00:00.000Z',
};

describe('inputNames', () => {
  it('never shows an internal key and does not repeat itself', () => {
    expect(inputNames(['txns.h1', 'txns.h6', 'liquidityUsd', 'somethingNew'])).toEqual([
      'Trade counts',
      'Liquidity',
      'Other data',
    ]);
  });
});

describe('bySeverity', () => {
  it('puts the gravest first', () => {
    const flags = [{ severity: 'info' as const }, { severity: 'critical' as const }];
    expect(bySeverity(flags).map((f) => f.severity)).toEqual(['critical', 'info']);
  });
});

describe('maxSizeSentence', () => {
  it.each([
    [{}, 'You could likely sell about $2,000 with under 3% loss right now.'],
    [
      { maxSizeForLossPct3: '25000' },
      'You could likely sell $25,000 or more with under 3% loss right now.',
    ],
    [{ maxSizeForLossPct3: '0' }, 'Even a small sale would lose more than 3% right now.'],
    [
      { method: 'amm_estimate' as const },
      'Rough estimate: up to about $2,000 could be sold with under 3% loss.',
    ],
    [{ maxSizeForLossPct3: null }, null],
  ])('describes %o', (change, sentence) => {
    expect(maxSizeSentence({ ...exit, ...change })).toBe(sentence);
  });
});
