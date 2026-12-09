import { analysisKeys, DEFAULT_POSITION_SIZE_USD } from '@degenguard/shared';
import { analysisOutcomeSchema } from '@degenguard/validation';

import { AppError } from '../errors.js';

export type TokenLookup = {
  tokenByMint: (mint: string) => Promise<{ id: string } | null>;
  /** Starts the same analysis the token page asks for. */
  enqueueAnalysis: (data: { mint: string; positionSizeUsd: string }) => Promise<unknown>;
  readRedis: (key: string) => Promise<string | null>;
  waitMs?: number;
  pollMs?: number;
};

/** The stored token, analyzing it first when this is the first time anyone looked (FR-WATCH-03). */
export async function tokenFor(deps: TokenLookup, mint: string): Promise<{ id: string }> {
  const known = await deps.tokenByMint(mint);
  if (known) return known;

  await deps.enqueueAnalysis({ mint, positionSizeUsd: DEFAULT_POSITION_SIZE_USD });
  const until = Date.now() + (deps.waitMs ?? 15_000);
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, deps.pollMs ?? 300));
    const found = await deps.tokenByMint(mint);
    if (found) return found;
  }
  const stored = await deps.readRedis(
    analysisKeys.result(mint, String(Number(DEFAULT_POSITION_SIZE_USD))),
  );
  const outcome = analysisOutcomeSchema.safeParse(stored === null ? null : JSON.parse(stored));
  if (outcome.success && outcome.data.outcome === 'not_supported') {
    throw new AppError(
      'ERR_TOKEN_NOT_SUPPORTED',
      'We found no Solana trading pool for this token that we can analyze.',
    );
  }
  throw new AppError(
    'ERR_PROVIDER_UNAVAILABLE',
    'We could not analyze this token yet. Please try again shortly.',
  );
}
