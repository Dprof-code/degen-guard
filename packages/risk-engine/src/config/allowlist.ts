// Issuers whose controls are expected (SCORING §4.2, PROVISIONAL). An entry covers an
// active mint or freeze authority and a Token-2022 permanent delegate, nothing else.

export type AllowlistedIssuer = { symbol: string; reason: string };

const STABLECOIN =
  'This issuer can mint, freeze or move tokens. That is normal for regulated stablecoins.';

const ISSUERS = new Map<string, AllowlistedIssuer>([
  ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', { symbol: 'USDC', reason: STABLECOIN }],
  ['Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', { symbol: 'USDT', reason: STABLECOIN }],
  ['2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', { symbol: 'PYUSD', reason: STABLECOIN }],
]);

/** Matched by mint address only: anyone can name a token "USDC". */
export const allowlistedIssuer = (mint: string): AllowlistedIssuer | null =>
  ISSUERS.get(mint) ?? null;
