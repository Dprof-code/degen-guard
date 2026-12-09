// Calls to /api/v1/* on this origin, checked against the shared schemas.
import type { ErrorCode } from '@degenguard/shared';
import {
  analysisPendingSchema,
  analysisResponseSchema,
  errorEnvelopeSchema,
  exitabilityResponseSchema,
} from '@degenguard/validation';
import type { z } from 'zod';

import { ERROR_COPY } from './errors';

export class ApiError extends Error {
  constructor(readonly code: ErrorCode) {
    super(ERROR_COPY[code]);
    this.name = 'ApiError';
  }
}

export type Pending = { status: 'PENDING'; pollUrl: string };

export const isPending = (value: object): value is Pending =>
  'status' in value && value.status === 'PENDING';

async function request<S extends z.ZodType>(
  path: string,
  schema: S,
  init?: RequestInit,
): Promise<z.output<S> | Pending> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(path, init);
    body = await response.json();
  } catch {
    throw new ApiError('ERR_PROVIDER_UNAVAILABLE');
  }
  if (!response.ok) {
    const failure = errorEnvelopeSchema.safeParse(body);
    throw new ApiError(failure.success ? failure.data.error.code : 'ERR_INTERNAL');
  }
  if (response.status === 202) return analysisPendingSchema.parse(body);
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError('ERR_INTERNAL');
  return parsed.data;
}

export const analyzeToken = (mint: string, positionSizeUsd?: string) =>
  request('/api/v1/tokens/analyze', analysisResponseSchema, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mint, positionSizeUsd }),
  });

export const getExitability = (mint: string, sizeUsd: string) =>
  request(
    `/api/v1/tokens/${encodeURIComponent(mint)}/exitability?sizeUsd=${encodeURIComponent(sizeUsd)}`,
    exitabilityResponseSchema,
  );

export const getAnalysis = (mint: string) =>
  request(`/api/v1/tokens/${encodeURIComponent(mint)}`, analysisResponseSchema);
