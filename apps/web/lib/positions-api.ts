// Manual position calls to /api/v1/positions (TDD §6.7). Amounts travel as decimal text.
import {
  positionDetailSchema,
  positionsResponseSchema,
  type CreatePosition,
  type PatchPosition,
  type PositionDetail,
  type PositionView,
} from '@degenguard/validation';

import { call, send } from './http';

export type { PositionDetail, PositionView };

const encode = encodeURIComponent;

export const getPositions = async (): Promise<PositionView[]> =>
  (await call('GET', '/api/v1/positions', positionsResponseSchema)).data;

export const getPosition = (id: string) =>
  call('GET', `/api/v1/positions/${encode(id)}`, positionDetailSchema);

export const addPosition = (body: CreatePosition) =>
  call('POST', '/api/v1/positions', positionDetailSchema, body);

export const changePosition = (id: string, body: PatchPosition) =>
  call('PATCH', `/api/v1/positions/${encode(id)}`, positionDetailSchema, body);

export const closePosition = (id: string) => send('DELETE', `/api/v1/positions/${encode(id)}`);

const NUMBER = /^(?:0|[1-9]\d{0,19})(?:\.\d{1,18})?$/;

/** What a person typed into a number box, cleaned, or null when it is not a plain positive number. */
export function cleanNumber(text: string): string | null {
  const value = text.trim().replace(/,/g, '');
  return NUMBER.test(value) && Number(value) > 0 ? value : null;
}
