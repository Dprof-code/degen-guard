import type { ErrorCode } from '@degenguard/shared';

/** What happened and what to do next, for every API error code. */
export const ERROR_COPY: Record<ErrorCode, string> = {
  ERR_UNAUTHENTICATED: 'Please sign in to continue.',
  ERR_FORBIDDEN: 'You do not have access to this.',
  ERR_NOT_FOUND: 'We could not find that. Check the link, or check the token again.',
  ERR_VALIDATION: 'Something in that request was not valid. Check the fields and try again.',
  ERR_RATE_LIMITED: 'Too many checks in a short time. Wait a few minutes and try again.',
  ERR_INVALID_MINT: 'That is not a Solana token address. Paste the token’s mint address.',
  ERR_TOKEN_NOT_SUPPORTED:
    'We found no Solana trading pool for this token, so there is nothing to analyze.',
  ERR_PROVIDER_UNAVAILABLE: 'Market data is unavailable right now. Try again shortly.',
  ERR_DATA_BUDGET_EXHAUSTED: 'Today’s data allowance is used up. Try again tomorrow.',
  ERR_LIMIT_REACHED: 'You have reached the limit for this. Remove one to add another.',
  ERR_CONFLICT: 'That is not possible right now. Stop the running replay first, then try again.',
  ERR_SIGNATURE_INVALID: 'That wallet signature could not be verified. Try signing in again.',
  ERR_NONCE_EXPIRED: 'That sign-in request expired. Start again.',
  ERR_CODE_INVALID: 'That code is wrong or expired. Request a new one.',
  ERR_TELEGRAM_HASH_INVALID: 'Telegram sign-in could not be verified. Try again.',
  ERR_IDENTITY_IN_USE: 'That sign-in method already belongs to another account.',
  ERR_LAST_IDENTITY: 'Add another sign-in method before removing this one.',
  ERR_WALLET_NOT_VERIFIED: 'Prove this wallet is yours by signing in with it first.',
  ERR_AI_UNAVAILABLE: 'Explanations are unavailable right now. The scores are unaffected.',
  ERR_AI_QUOTA: 'You have used the explanations available for now. Try again later.',
  ERR_INTERNAL: 'Something went wrong on our side. Try again.',
};
