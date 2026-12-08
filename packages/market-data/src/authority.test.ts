import { describe, expect, it } from 'vitest';

import { resolveAuthority } from './authority.js';

describe('resolveAuthority', () => {
  it('uses the onchain value and records a mismatch', () => {
    expect(resolveAuthority('active', 'no')).toEqual({
      status: 'active',
      source: 'solana_rpc',
      disagreement: true,
    });
  });

  it.each([
    ['revoked', 'no'],
    ['active', 'yes'],
    ['revoked', null],
  ] as const)('reports no mismatch for %s and %s', (onchain, reported) => {
    expect(resolveAuthority(onchain, reported)).toMatchObject({ disagreement: false });
  });

  it.each([
    ['yes', 'active'],
    ['no', 'revoked'],
  ])('falls back to CoinGecko "%s" when the RPC is silent', (reported, status) => {
    expect(resolveAuthority(null, reported)).toMatchObject({ status, source: 'coingecko' });
  });

  it('stays unknown when neither source knows', () => {
    expect(resolveAuthority(null, null)).toEqual({
      status: 'unknown',
      source: null,
      disagreement: false,
    });
  });
});
