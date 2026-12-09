// Account calls to /api/v1/*, checked against the shared schemas (TDD §6.4).
import {
  errorEnvelopeSchema,
  meResponseSchema,
  signInResponseSchema,
  walletNonceResponseSchema,
  type MeResponse,
} from '@degenguard/validation';
import type { z } from 'zod';

import { ApiError } from './api';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

async function fetchOk(method: Method, path: string, body?: object): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      ...(body
        ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : {}),
    });
  } catch {
    throw new ApiError('ERR_PROVIDER_UNAVAILABLE');
  }
  if (!response.ok) {
    const failure = errorEnvelopeSchema.safeParse(await response.json().catch(() => null));
    throw new ApiError(failure.success ? failure.data.error.code : 'ERR_INTERNAL');
  }
  return response;
}

async function call<S extends z.ZodType>(
  method: Method,
  path: string,
  schema: S,
  body?: object,
): Promise<z.output<S>> {
  const response = await fetchOk(method, path, body);
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ApiError('ERR_INTERNAL');
  return parsed.data;
}

/** For calls that answer with no body. */
async function send(method: Method, path: string, body?: object): Promise<void> {
  await fetchOk(method, path, body);
}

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
