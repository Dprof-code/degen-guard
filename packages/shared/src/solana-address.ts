const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** True for base58 text that decodes to exactly 32 bytes. */
export function isSolanaAddress(value: string): boolean {
  // 32 bytes never need more than 44 characters.
  if (value.length < 32 || value.length > 44) return false;

  let number = 0n;
  for (const character of value) {
    const digit = ALPHABET.indexOf(character);
    if (digit < 0) return false;
    number = number * 58n + BigInt(digit);
  }

  // Each leading "1" stands for a zero byte.
  let bytes = 0;
  while (value[bytes] === '1') bytes += 1;
  for (; number > 0n; number >>= 8n) bytes += 1;
  return bytes === 32;
}
