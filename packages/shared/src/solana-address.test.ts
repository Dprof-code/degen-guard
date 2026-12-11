import { describe, expect, it } from 'vitest';

import { decodeBase58, encodeBase58, isSolanaAddress, isTokenId } from './solana-address.js';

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

describe('decodeBase58', () => {
  it('decodes leading ones as zero bytes', () => {
    expect([...(decodeBase58('112') ?? [])]).toEqual([0, 0, 1]);
  });

  it('refuses text outside the alphabet and empty text', () => {
    expect(decodeBase58('0OIl')).toBeNull();
    expect(decodeBase58('')).toBeNull();
  });

  it('gives 32 bytes for an address', () => {
    expect(decodeBase58('So11111111111111111111111111111111111111112')?.length).toBe(32);
  });
});

describe('encodeBase58', () => {
  it('writes leading zero bytes as ones', () => {
    expect(encodeBase58(Uint8Array.from([0, 0, 1]))).toBe('112');
    expect(encodeBase58(new Uint8Array())).toBe('');
  });

  it('round-trips an address and random bytes', () => {
    const address = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    expect(encodeBase58(decodeBase58(address) ?? new Uint8Array())).toBe(address);
    const bytes = Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + 11) % 256);
    expect([...(decodeBase58(encodeBase58(bytes)) ?? [])]).toEqual([...bytes]);
  });
});

describe('isTokenId', () => {
  const mint = '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx';

  it('accepts a Solana address and a replayed one', () => {
    expect(isTokenId(mint)).toBe(true);
    expect(isTokenId(`SIM-${mint}`)).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isTokenId('SIM-')).toBe(false);
    expect(isTokenId('SIM-nonsense')).toBe(false);
    expect(isTokenId(`SIMULATED-${mint}`)).toBe(false);
    expect(isTokenId('')).toBe(false);
  });
});
