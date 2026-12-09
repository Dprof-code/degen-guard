import type { Sources } from './build.js';

// The latest provider responses for a monitored token, so a refresh can replace one piece
// (such as the pool) and score again without fetching everything. Written only by us.
export const SOURCES_VERSION = 1;
export const SOURCES_TTL_S = 3 * 86_400;

export const sourcesKey = (mint: string) => `degenguard:sources:${mint}`;

export const serializeSources = (sources: Sources): string =>
  JSON.stringify({ version: SOURCES_VERSION, sources });

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const date = (value: unknown): Date | null => {
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

// A fetched piece comes back with a real Date, or as missing when it cannot be read.
function revive(piece: unknown): { data: never; at: Date } | null {
  if (!isObject(piece)) return null;
  const at = date(piece['at']);
  return at && 'data' in piece ? ({ ...piece, at } as { data: never; at: Date }) : null;
}

/** The stored sources, or null when absent, from another version, or damaged. */
export function parseSources(text: string | null): Sources | null {
  if (text === null) return null;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(body) || body['version'] !== SOURCES_VERSION || !isObject(body['sources'])) {
    return null;
  }
  const raw = body['sources'];
  const pools = revive(raw['pools']);
  if (!pools || !Array.isArray((pools.data as unknown[] | undefined) ?? null)) return null;
  if (!isObject(raw['exit']) || !Array.isArray(raw['liquidityHistory'])) return null;

  const security = raw['mintSecurity'];
  const mintSecurity = isObject(security)
    ? { ...security, observedAt: date(security['observedAt']) }
    : null;
  if (isObject(security) && mintSecurity?.observedAt === null) return null;

  return {
    token: revive(raw['token']),
    info: revive(raw['info']),
    pools,
    pool: revive(raw['pool']),
    candles: revive(raw['candles']),
    trades: revive(raw['trades']),
    topHolders: revive(raw['topHolders']),
    holdersChart: revive(raw['holdersChart']),
    mintSecurity: mintSecurity as Sources['mintSecurity'],
    exit: raw['exit'] as Sources['exit'],
    liquidityHistory: raw['liquidityHistory'] as Sources['liquidityHistory'],
  } as Sources;
}
