import { createPublicKey, verify } from 'node:crypto';

import { decodeBase58 } from '@degenguard/shared';

// Sign-In With Solana (TDD §6.4). The wallet signs a message; it never signs a transaction.
export const SIWS_TTL_S = 600;

export type SiwsFields = {
  domain: string;
  uri: string;
  publicKey: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
};

export function buildSiwsMessage(fields: SiwsFields): string {
  return [
    `${fields.domain} wants you to sign in with your Solana account:`,
    fields.publicKey,
    '',
    'Sign in to DegenGuard. This does not send a transaction or cost fees.',
    '',
    `URI: ${fields.uri}`,
    'Version: 1',
    `Nonce: ${fields.nonce}`,
    `Issued At: ${fields.issuedAt}`,
    `Expiration Time: ${fields.expirationTime}`,
  ].join('\n');
}

/** Reads the fields back out; null unless it is exactly what `buildSiwsMessage` writes. */
export function parseSiwsMessage(message: string): SiwsFields | null {
  const lines = message.split('\n');
  const domain = /^(\S+) wants you to sign in with your Solana account:$/.exec(lines[0] ?? '')?.[1];
  const field = (label: string, line: number) =>
    lines[line]?.startsWith(`${label}: `) ? lines[line].slice(label.length + 2) : undefined;
  const publicKey = lines[1];
  const uri = field('URI', 5);
  const nonce = field('Nonce', 7);
  const issuedAt = field('Issued At', 8);
  const expirationTime = field('Expiration Time', 9);
  if (
    domain === undefined ||
    publicKey === undefined ||
    uri === undefined ||
    nonce === undefined ||
    issuedAt === undefined ||
    expirationTime === undefined
  ) {
    return null;
  }
  const fields = { domain, uri, publicKey, nonce, issuedAt, expirationTime };
  // Anything extra, reordered or altered no longer matches.
  return buildSiwsMessage(fields) === message ? fields : null;
}

// Wraps a raw 32-byte Ed25519 public key as the DER structure Node expects.
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/** True when `signature` (base58) is the key's Ed25519 signature over the message text. */
export function verifySolanaSignature(
  publicKey: string,
  message: string,
  signature: string,
): boolean {
  const key = decodeBase58(publicKey);
  const sig = decodeBase58(signature);
  if (key?.length !== 32 || sig?.length !== 64) return false;
  try {
    const keyObject = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, key]),
      format: 'der',
      type: 'spki',
    });
    return verify(null, Buffer.from(message, 'utf8'), keyObject, sig);
  } catch {
    return false;
  }
}
