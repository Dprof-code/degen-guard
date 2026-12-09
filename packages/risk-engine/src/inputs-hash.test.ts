import { observations, observed } from '@degenguard/scoring/testing';
import { describe, expect, it } from 'vitest';

import { assessToken } from './assess.js';
import { inputsHash } from './inputs-hash.js';

describe('inputsHash', () => {
  it('gives identical inputs an identical hash and result', () => {
    const [first, second] = [observations(), observations()];

    expect(inputsHash(first, '500')).toMatch(/^[0-9a-f]{64}$/);
    expect(inputsHash(second, '500')).toBe(inputsHash(first, '500'));
    expect(assessToken(second, '500')).toEqual(assessToken(first, '500'));
  });

  it('ignores key order and when the data was ingested', () => {
    const set = observations();
    const reordered = {
      ...Object.fromEntries(Object.entries(set).reverse()),
      priceUsd: { ...set.priceUsd, ingestedAt: '2027-01-01T00:00:00.000Z' },
    } as typeof set;

    expect(inputsHash(reordered, '500')).toBe(inputsHash(set, '500'));
  });

  it.each([
    ['a value', observations({ priceUsd: observed('1.09') }), '500'],
    ['a status', observations({ priceUsd: { ...observed('1.08'), status: 'stale' } }), '500'],
    ['the size', observations(), '1000'],
  ])('changes with %s', (_name, set, size) => {
    expect(inputsHash(set, size)).not.toBe(inputsHash(observations(), '500'));
  });
});
