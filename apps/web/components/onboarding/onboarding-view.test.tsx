import { describe, expect, it } from 'vitest';

import { validSize } from './onboarding-view';

describe('validSize', () => {
  it.each([
    ['10', true],
    ['500', true],
    ['1000000', true],
    ['9.99', false],
    ['1000001', false],
    ['', false],
    ['abc', false],
  ])('%j is %s', (value, expected) => {
    expect(validSize(value)).toBe(expected);
  });
});
