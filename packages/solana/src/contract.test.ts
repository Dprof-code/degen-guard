import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseMintAccount } from './mint-security.js';

// Recorded by `pnpm verify:providers`.
const recorded = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../../fixtures/solana/verify/${name}.json`, import.meta.url), 'utf8'),
  );

const read = (name: string) => parseMintAccount('recorded', recorded(name), new Date(0));

describe('recorded mint accounts', () => {
  it('reads an SPL mint with revoked authorities', () => {
    expect(read('mint_spl')).toMatchObject({
      program: 'spl',
      mintAuthority: 'revoked',
      freezeAuthority: 'revoked',
      token2022: null,
    });
  });

  it('reads a Token-2022 mint with a permanent delegate', () => {
    expect(read('mint_token2022')).toMatchObject({
      program: 'token2022',
      mintAuthority: 'active',
      freezeAuthority: 'active',
      token2022: { permanentDelegate: true, transferHook: false, transferFeeBps: 0 },
    });
  });
});
