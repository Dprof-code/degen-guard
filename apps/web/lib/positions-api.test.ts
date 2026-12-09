import { describe, expect, it } from 'vitest';

import { cleanNumber } from './positions-api';

describe('cleanNumber', () => {
  it.each([
    ['1500', '1500'],
    [' 1,500.25 ', '1500.25'],
    ['0.0025', '0.0025'],
  ])('accepts %j', (text, expected) => {
    expect(cleanNumber(text)).toBe(expected);
  });

  it.each(['', '0', '-3', 'abc', '1e5', '.5', '5.', '1.2.3'])('refuses %j', (text) => {
    expect(cleanNumber(text)).toBeNull();
  });
});
