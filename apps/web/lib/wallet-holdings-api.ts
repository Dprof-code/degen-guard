// Wallet holdings calls to /api/v1/wallet/holdings (TDD §6.7).
import {
  importHoldingsResponseSchema,
  walletHoldingsResponseSchema,
  type Holding,
  type ImportHoldingsResponse,
} from '@degenguard/validation';

import { call } from './http';

export type { Holding, ImportHoldingsResponse };

export const getHoldings = async () =>
  (await call('GET', '/api/v1/wallet/holdings', walletHoldingsResponseSchema)).wallets;

export const importHoldings = (publicKey: string, mints: string[]) =>
  call('POST', '/api/v1/wallet/holdings/import', importHoldingsResponseSchema, {
    publicKey,
    mints,
  });

/** Why a token was not added, in plain words. */
export const SKIP_WORDS = {
  not_held: 'This wallet no longer holds it.',
  not_supported: 'We found no trading pool for it that we can analyze.',
  unavailable: 'We could not analyze it just now. Try again shortly.',
  limit: 'You have reached the limit of tracked positions.',
} as const;
