import { describe, expect, it } from 'vitest';

import { formatPercent, formatUsd, relativeTime, shortAddress } from './format';

describe('formatting', () => {
  it.each([
    ['1300000', '$1.3M'],
    ['4700', '$4,700'],
    ['500', '$500'],
    ['494.6', '$494.60'],
    ['0.000012345', '$0.00001235'],
    [null, '—'],
    ['abc', '—'],
  ])('shows %s as %s', (value, shown) => {
    expect(formatUsd(value)).toBe(shown);
  });

  it('never shows a missing percentage as 0', () => {
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(0)).toBe('0.0%');
  });

  it('shortens addresses and describes ages', () => {
    expect(shortAddress('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN')).toBe('JUPy…DvCN');
    const now = Date.parse('2026-12-09T12:00:00Z');
    expect(relativeTime('2026-12-09T11:59:40Z', now)).toBe('just now');
    expect(relativeTime('2026-12-09T11:56:00Z', now)).toBe('4 min ago');
    expect(relativeTime('2026-12-09T09:00:00Z', now)).toBe('3 h ago');
  });
});
