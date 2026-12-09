import { analysisKeys } from '@degenguard/shared';
import type { AnalysisOutcome, AnalysisResponse } from '@degenguard/validation';
import { describe, expect, it, vi } from 'vitest';

import { buildApp } from '../app.js';
import { fakeSystem } from '../test-support.js';
import type { TokenDeps } from './tokens.js';

const MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

const score = (kind: 'entry' | 'safety' | 'exitability') => ({
  kind,
  value: 60,
  status: 'OK' as const,
  label: 'Caution',
  confidence: { value: 0.9, label: 'high' as const },
  coverage: 0.9,
  factors: [],
  overrides: [],
  flags: [],
  scoringVersion: '2026.12-v1',
  asOf: '2026-12-09T00:00:00.000Z',
});

const analysis: AnalysisResponse = {
  token: { mint: MINT, symbol: 'S', name: 'S', decimals: 6, program: 'spl', isSimulated: false },
  primaryPool: { address: 'p', dex: 'orca', dexType: 'clmm', quote: 'SOL', createdAt: null },
  market: {
    priceUsd: '0.2',
    liquidityUsd: null,
    volume24hUsd: null,
    priceChange: { m15: null, h1: 1, h6: null, h24: null },
    fdvUsd: null,
    poolAgeHours: null,
  },
  scores: { entry: score('entry'), safety: score('safety'), exitability: score('exitability') },
  exit: null,
  flags: [],
  summary: 'Liquidity looks solid.',
  thesis: {
    state: 'NO_SETUP',
    reasons: ['Entry below 65'],
    entryZone: null,
    rationale: [],
    confirmations: [],
    invalidations: [],
    referenceLevels: [],
    baseline: null,
    lowEntryStreak: 0,
    createdAt: null,
    expiresAt: null,
    scoringVersion: '2026.12-v1',
  },
  references: { gtScore: null, gtScoreDetails: null },
  freshness: { oldestInputAgeSeconds: 1, staleInputs: [], updatedEvery: 'on demand' },
  missing: [{ key: 'liquidityUsd', reason: 'Not reported by provider' }],
  sources: [],
  asOf: '2026-12-09T00:00:00.000Z',
  isSimulated: false,
};

/** A worker stand-in: the job writes `outcome` as soon as it is queued. */
async function setup(outcome: AnalysisOutcome | null, overrides: Partial<TokenDeps> = {}) {
  const redis = new Map<string, string>();
  const enqueue = vi.fn(({ mint, positionSizeUsd }: Parameters<TokenDeps['enqueue']>[0]) => {
    if (outcome) {
      redis.set(analysisKeys.result(mint, positionSizeUsd), JSON.stringify(outcome));
      if (outcome.outcome === 'ok') {
        redis.set(analysisKeys.latest(mint), JSON.stringify(outcome));
      }
    }
    return Promise.resolve();
  });
  const app = await buildApp({
    logger: false,
    isProduction: true,
    system: fakeSystem(),
    tokens: {
      readRedis: (key) => Promise.resolve(redis.get(key) ?? null),
      markPending: (key) => Promise.resolve(redis.set(key, '1')),
      enqueue,
      guestLimit: () => Promise.resolve(100),
      waitMs: 50,
      pollMs: 5,
      ...overrides,
    },
  });
  const analyze = (payload: object) =>
    app.inject({ method: 'POST', url: '/api/v1/tokens/analyze', payload });
  const read = (mint: string) => app.inject({ method: 'GET', url: `/api/v1/tokens/${mint}` });
  return { app, analyze, read, enqueue };
}

describe('GET /api/v1/tokens/:mint/thesis', () => {
  const url = `/api/v1/tokens/${MINT}/thesis`;

  it('returns the setup of the latest analysis', async () => {
    const { app, analyze } = await setup({ outcome: 'ok', analysis });
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(404);

    await analyze({ mint: MINT });

    expect((await app.inject({ method: 'GET', url })).json()).toEqual(analysis.thesis);
  });
});

describe('GET /api/v1/tokens/:mint/exitability', () => {
  const url = (query = '') => `/api/v1/tokens/${MINT}/exitability${query}`;

  it('analyzes the asked size and returns the exit part', async () => {
    const { app, enqueue } = await setup({ outcome: 'ok', analysis });

    const response = await app.inject({ method: 'GET', url: url('?sizeUsd=2000') });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ exitability: score('exitability'), exit: null });
    expect(enqueue.mock.calls).toEqual([[{ mint: MINT, positionSizeUsd: '2000' }]]);
  });

  it('answers PENDING with a link that keeps the size', async () => {
    const { app } = await setup(null);

    const response = await app.inject({ method: 'GET', url: url('?sizeUsd=2000') });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ status: 'PENDING', pollUrl: url('?sizeUsd=2000') });
  });

  it.each(['?sizeUsd=9', '?sizeUsd=1000001', '?sizeUsd=abc'])('rejects %s', async (query) => {
    const { app, enqueue } = await setup({ outcome: 'ok', analysis });

    const response = await app.inject({ method: 'GET', url: url(query) });

    expect(response.statusCode).toBe(422);
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/tokens/analyze', () => {
  it('returns the analysis and serves it again without a new job', async () => {
    const { analyze, read, enqueue } = await setup({ outcome: 'ok', analysis });

    const first = await analyze({ mint: MINT });
    const second = await analyze({ mint: ` ${MINT} `, positionSizeUsd: '500.00' });

    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual(analysis);
    expect(second.json()).toEqual(analysis);
    expect(enqueue.mock.calls).toEqual([[{ mint: MINT, positionSizeUsd: '500' }]]);
    expect((await read(MINT)).json()).toEqual(analysis);
  });

  it.each(['not-a-mint', '0x6B175474E89094C44Da98b954EedeAC495271d0F'])(
    'rejects "%s" as an invalid mint before queueing',
    async (mint) => {
      const { analyze, enqueue } = await setup(null);

      const response = await analyze({ mint });

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ error: { code: 'ERR_INVALID_MINT' } });
      expect(enqueue).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['not_supported', 404, 'ERR_TOKEN_NOT_SUPPORTED'],
    ['unavailable', 503, 'ERR_PROVIDER_UNAVAILABLE'],
    ['budget_exhausted', 503, 'ERR_DATA_BUDGET_EXHAUSTED'],
  ] as const)('maps %s to %d %s', async (outcome, status, code) => {
    const { analyze } = await setup({ outcome });

    const response = await analyze({ mint: MINT });

    expect(response.statusCode).toBe(status);
    expect(response.json()).toMatchObject({ error: { code } });
  });

  it('answers PENDING when the job is slow, and so does the poll URL', async () => {
    const { analyze, read } = await setup(null);

    const response = await analyze({ mint: MINT });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ status: 'PENDING', pollUrl: `/api/v1/tokens/${MINT}` });
    expect((await read(MINT)).statusCode).toBe(202);
  });

  it('validates the position size', async () => {
    const { analyze } = await setup(null);

    expect((await analyze({ mint: MINT, positionSizeUsd: '5' })).statusCode).toBe(422);
    expect((await analyze({ mint: MINT, positionSizeUsd: '-100' })).statusCode).toBe(422);
  });

  it('limits guests', async () => {
    const { analyze } = await setup(
      { outcome: 'ok', analysis },
      {
        guestLimit: () => Promise.resolve(2),
      },
    );

    await analyze({ mint: MINT });
    await analyze({ mint: MINT });
    const third = await analyze({ mint: MINT });

    expect(third.statusCode).toBe(429);
    expect(third.json()).toMatchObject({ error: { code: 'ERR_RATE_LIMITED' } });
    expect(third.headers['retry-after']).toBeDefined();
  });
});

describe('GET /api/v1/tokens/{mint}', () => {
  it('is 404 for a token never analyzed', async () => {
    const { read } = await setup(null);

    expect((await read(MINT)).json()).toMatchObject({ error: { code: 'ERR_NOT_FOUND' } });
  });
});

describe('API documentation', () => {
  it('describes the token routes', async () => {
    const app = await buildApp({
      logger: false,
      isProduction: false,
      system: fakeSystem(),
      tokens: {
        readRedis: () => Promise.resolve(null),
        markPending: () => Promise.resolve(),
        enqueue: () => Promise.resolve(),
        guestLimit: () => Promise.resolve(5),
      },
    });

    const response = await app.inject({ method: 'GET', url: '/api/docs/json' });

    expect(response.statusCode).toBe(200);
    expect(Object.keys(response.json<{ paths: object }>().paths)).toEqual(
      expect.arrayContaining(['/api/v1/tokens/analyze', '/api/v1/tokens/{mint}']),
    );
  });
});
