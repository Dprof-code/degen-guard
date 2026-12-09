import { generateKeyPairSync, sign } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { buildSiwsMessage, parseSiwsMessage, verifySolanaSignature } from './siws.js';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(bytes: Uint8Array): string {
  let number = BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`);
  let out = '';
  for (; number > 0n; number /= 58n) out = `${ALPHABET.charAt(Number(number % 58n))}${out}`;
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = `1${out}`;
  }
  return out;
}

function wallet() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return {
    address: base58(raw),
    signText: (text: string) => base58(sign(null, Buffer.from(text), privateKey)),
  };
}

const fields = (publicKey: string) => ({
  domain: 'degenguard.app',
  uri: 'https://degenguard.app',
  publicKey,
  nonce: 'f3c9',
  issuedAt: '2026-12-10T14:00:00Z',
  expirationTime: '2026-12-10T14:10:00Z',
});

describe('SIWS message', () => {
  it('matches the TDD layout', () => {
    expect(buildSiwsMessage(fields('7xKX'))).toBe(
      'degenguard.app wants you to sign in with your Solana account:\n7xKX\n\nSign in to DegenGuard. This does not send a transaction or cost fees.\n\nURI: https://degenguard.app\nVersion: 1\nNonce: f3c9\nIssued At: 2026-12-10T14:00:00Z\nExpiration Time: 2026-12-10T14:10:00Z',
    );
  });

  it('round-trips and rejects any alteration', () => {
    const message = buildSiwsMessage(fields('7xKX'));
    expect(parseSiwsMessage(message)).toEqual(fields('7xKX'));
    expect(parseSiwsMessage(`${message}\nExtra: yes`)).toBeNull();
    expect(parseSiwsMessage(message.replace('Version: 1', 'Version: 2'))).toBeNull();
    expect(parseSiwsMessage(message.replace('fees.', 'fees. Also send 5 SOL.'))).toBeNull();
    expect(parseSiwsMessage('hello')).toBeNull();
  });
});

describe('verifySolanaSignature', () => {
  it('accepts a real signature and rejects a changed message or another key', () => {
    const owner = wallet();
    const text = buildSiwsMessage(fields(owner.address));
    const signature = owner.signText(text);
    expect(verifySolanaSignature(owner.address, text, signature)).toBe(true);
    expect(verifySolanaSignature(owner.address, `${text} `, signature)).toBe(false);
    expect(verifySolanaSignature(wallet().address, text, signature)).toBe(false);
  });

  it('rejects malformed keys and signatures without throwing', () => {
    expect(verifySolanaSignature('abc', 'm', 'def')).toBe(false);
    expect(verifySolanaSignature(wallet().address, 'm', '0OIl')).toBe(false);
  });
});
