// Small JSON helpers for /api/v1/* calls: failures become an ApiError with the API's error code.
import { errorEnvelopeSchema } from '@degenguard/validation';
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

export async function call<S extends z.ZodType>(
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
export async function send(method: Method, path: string, body?: object): Promise<void> {
  await fetchOk(method, path, body);
}
