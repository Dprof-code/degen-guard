const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** The bytes behind base58 text, or null when it is not valid base58. */
export function decodeBase58(value: string): Uint8Array | null {
  if (value === '') return null;
  let number = 0n;
  for (const character of value) {
    const digit = ALPHABET.indexOf(character);
    if (digit < 0) return null;
    number = number * 58n + BigInt(digit);
  }

  // Each leading "1" stands for a zero byte.
  let zeros = 0;
  while (value[zeros] === '1') zeros += 1;
  const tail: number[] = [];
  for (; number > 0n; number >>= 8n) tail.unshift(Number(number & 0xffn));
  return Uint8Array.from([...new Array<number>(zeros).fill(0), ...tail]);
}

/** True for base58 text that decodes to exactly 32 bytes. */
export function isSolanaAddress(value: string): boolean {
  // 32 bytes never need more than 44 characters.
  if (value.length < 32 || value.length > 44) return false;
  return decodeBase58(value)?.length === 32;
}

/** Base58 text for bytes, the form Solana uses for addresses and signatures. */
export function encodeBase58(bytes: Uint8Array): string {
  let number = 0n;
  for (const byte of bytes) number = number * 256n + BigInt(byte);
  let text = '';
  for (; number > 0n; number /= 58n) text = `${ALPHABET.charAt(Number(number % 58n))}${text}`;
  // A zero byte at the front is written as "1".
  let zeros = 0;
  while (bytes[zeros] === 0) zeros += 1;
  return `${'1'.repeat(zeros)}${text}`;
}

const SIMULATED_PREFIX = 'SIM-';

/**
 * A token a page or the token routes can be opened for: a Solana address, or a replayed token,
 * which is a real recorded address with `SIM-` in front (MONITORING §14).
 */
export function isTokenId(value: string): boolean {
  if (isSolanaAddress(value)) return true;
  return (
    value.startsWith(SIMULATED_PREFIX) && isSolanaAddress(value.slice(SIMULATED_PREFIX.length))
  );
}
