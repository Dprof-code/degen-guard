import type { Trade } from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { largestSellUsd } from './trades.js';

const trade = (kind: Trade['kind'], volumeUsd: string | null): Trade => ({
  at: '2026-12-09T00:00:00.000Z',
  kind,
  volumeUsd,
  wallet: null,
});

describe('largestSellUsd', () => {
  it('ignores buys, however large', () => {
    const trades = [trade('sell', '10'), trade('buy', '900'), trade('sell', '250.5')];
    expect(largestSellUsd(trades)).toBe(250.5);
  });

  it('is 0 when nothing was sold', () => {
    expect(largestSellUsd([trade('buy', '900')])).toBe(0);
    expect(largestSellUsd([])).toBe(0);
  });

  it('is null without a list or without any sell size', () => {
    expect(largestSellUsd(null)).toBeNull();
    expect(largestSellUsd([trade('sell', null)])).toBeNull();
  });
});
