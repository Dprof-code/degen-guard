import { describe, expect, it } from 'vitest';

import { isSolanaAddress } from './solana-address.js';

describe('isSolanaAddress', () => {
  it.each([
    'So11111111111111111111111111111111111111112',
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    '11111111111111111111111111111111',
  ])('accepts %s', (address) => {
    expect(isSolanaAddress(address)).toBe(true);
  });

  it.each([
    '',
    'hello',
    // 0, O, I and l are not base58.
    '0PjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    // Right alphabet and length, but 33 bytes.
    'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz',
    // An Ethereum address.
    '0x6B175474E89094C44Da98b954EedeAC495271d0F',
  ])('rejects "%s"', (address) => {
    expect(isSolanaAddress(address)).toBe(false);
  });
});
