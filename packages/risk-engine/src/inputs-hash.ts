// SCORING §9: SHA-256 of the canonical normalized inputs, so a stored score can be
// matched to exactly what produced it.
import { createHash } from 'node:crypto';

import type { TokenObservationSet } from '@degenguard/shared';

/** JSON with sorted keys, without `ingestedAt`, which no score reads. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value ?? null);
  const entries = Object.entries(value)
    .filter(([key, child]) => key !== 'ingestedAt' && child !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`);
  return `{${entries.join(',')}}`;
}

export const inputsHash = (set: TokenObservationSet, positionSizeUsd: string): string =>
  createHash('sha256').update(canonical({ set, positionSizeUsd })).digest('hex');
