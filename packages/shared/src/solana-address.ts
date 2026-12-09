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
