// Account calls to /api/v1/*, checked against the shared schemas (TDD §6.4).
import {
  meResponseSchema,
  signInResponseSchema,
  walletNonceResponseSchema,
  type MeResponse,
} from '@degenguard/validation';

import { ApiError } from './api';
import { call, send } from './http';

/** The signed-in account, or null for a guest. */
export async function getMe(): Promise<MeResponse | null> {
  try {
    return await call('GET', '/api/v1/me', meResponseSchema);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'ERR_UNAUTHENTICATED') return null;
    throw error;
  }
}

export const startEmail = (email: string, link: boolean) =>
  send('POST', '/api/v1/auth/email/start', { email, link });

export const verifyEmail = (email: string, code: string, link: boolean) =>
  call('POST', '/api/v1/auth/email/verify', signInResponseSchema, { email, code, link });

export const getWalletChallenge = (publicKey: string) =>
  call('POST', '/api/v1/auth/wallet/nonce', walletNonceResponseSchema, { publicKey });

export const verifyWallet = (
  input: { publicKey: string; message: string; signature: string },
  link: boolean,
) => call('POST', '/api/v1/auth/wallet/verify', signInResponseSchema, { ...input, link });

export const verifyTelegram = (payload: Record<string, unknown>, link: boolean) =>
  call('POST', '/api/v1/auth/telegram/verify', signInResponseSchema, { ...payload, link });

export const signOut = () => send('POST', '/api/v1/auth/logout', {});

export const unlinkIdentity = (id: string) =>
  send('DELETE', `/api/v1/me/identities/${encodeURIComponent(id)}`);

export type SettingsChange = Partial<{
  defaultExitSizeUsd: number;
  telegramMinSeverity: MeResponse['settings']['telegramMinSeverity'];
  hideCriticalDefault: boolean;
  timezone: string;
}>;

export const saveSettings = (change: SettingsChange) =>
  call('PATCH', '/api/v1/me/settings', meResponseSchema.shape.settings, change);
