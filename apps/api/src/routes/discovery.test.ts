import type { FeedSource } from '@degenguard/database';
import { describe, expect, it } from 'vitest';

import { buildApp } from '../app.js';
import { fakeSystem } from '../test-support.js';

const NOW = new Date('2026-12-09T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

function source(mint: string, over: Partial<FeedSource> = {}, flags: string[] = []): FeedSource {
  const score = (value: number, f: string[] = []) => ({
    value,
    label: 'label',
    flags: f,
    asOf: hoursAgo(1),
  });
  return {
    mint,
    symbol: mint.toUpperCase(),
    name: mint,
    publishedAt: hoursAgo(5),
    scores: { entry: score(70, flags), safety: score(70), exitability: score(80) },
    liquidityUsd: '100000',
    volume24hUsd: '200000',
    volume6hUsd: '60000',
    poolCreatedAt: hoursAgo(100),
    liquidityChange6hPct: 5,
    liquidityDrawdown6hPct: 3,
    onLaunchpad: false,
    observedAt: hoursAgo(1),
    ...over,
  };
}

async function setup(sources: FeedSource[]) {
  let reads = 0;
  const app = await buildApp({
    logger: false,
    isProduction: false,
    system: fakeSystem(),
    discovery: {
      readSources: () => {
        reads += 1;
        return Promise.resolve(sources);
      },
      now: () => NOW,
    },
  });
  const get = (url: string) => app.inject({ method: 'GET', url: `/api/v1${url}` });
  return { get, reads: () => reads };
}

const mints = (response: { json: () => unknown }) =>
  (response.json() as { data: { mint: string }[] }).data.map((row) => row.mint);

describe('GET /discovery/feed', () => {
  const sources = [source('ok'), source('bad', {}, ['HONEYPOT'])];

  it('answers a guest, hiding critical risks by default', async () => {
    const { get } = await setup(sources);
    const response = await get('/discovery/feed');
    expect(response.statusCode).toBe(200);
    expect(mints(response)).toEqual(['ok']);
    expect(response.json()).toMatchObject({
      meta: { hasMore: false, nextCursor: null, updatedEvery: '10 min' },
    });
  });

  it('shows critical tokens, marked, with hideCritical=false', async () => {
    const { get } = await setup(sources);
    const response = await get('/discovery/feed?hideCritical=false');
    expect(mints(response)).toEqual(['bad', 'ok']);
    const bad = response
      .json<{ data: { mint: string; critical: boolean }[] }>()
      .data.find((row) => row.mint === 'bad');
    expect(bad?.critical).toBe(true);
  });

  it('takes the tab, sort and limit, and pages', async () => {
    const many = ['a', 'b', 'c'].map((m, i) => source(m, { liquidityUsd: String(1000 * (i + 1)) }));
    const { get } = await setup(many);
    const first = await get('/discovery/feed?sort=liquidity&limit=2');
    expect(mints(first)).toEqual(['c', 'b']);
    const cursor = first.json<{ meta: { nextCursor: string } }>().meta.nextCursor;
    const second = await get(`/discovery/feed?sort=liquidity&limit=2&cursor=${cursor}`);
    expect(mints(second)).toEqual(['a']);
  });

  it('refuses a query that is not valid with the standard error', async () => {
    const { get } = await setup(sources);
    for (const url of [
      '/discovery/feed?limit=51',
      '/discovery/feed?limit=0',
      '/discovery/feed?tab=nope',
      '/discovery/feed?sort=nope',
      '/discovery/feed?hideCritical=maybe',
      '/discovery/feed?minEntry=101',
      '/discovery/feed?minLiquidityUsd=-1',
    ]) {
      const response = await get(url);
      expect(response.statusCode, url).toBe(422);
      expect(response.json<{ error: { code: string } }>().error.code).toBe('ERR_VALIDATION');
    }
  });

  it('reads the database once for requests close together', async () => {
    const { get, reads } = await setup(sources);
    await get('/discovery/feed');
    await get('/discovery/screener');
    expect(reads()).toBe(1);
  });
});

describe('GET /discovery/screener', () => {
  it('applies the extra filters on top of the feed filters', async () => {
    const sources = [
      source('good', { poolCreatedAt: hoursAgo(50), liquidityDrawdown6hPct: 5 }),
      source('young', { poolCreatedAt: hoursAgo(5) }),
      source('drawn', { poolCreatedAt: hoursAgo(50), liquidityDrawdown6hPct: 40 }),
      source('curve', { poolCreatedAt: hoursAgo(50), onLaunchpad: true }),
    ];
    const { get } = await setup(sources);
    expect(
      mints(
        await get(
          '/discovery/screener?poolAgeMinH=24&maxLiqDrawdown6hPct=10&volumeTrend=positive&launchpad=exclude',
        ),
      ),
    ).toEqual(['good']);
    expect(mints(await get('/discovery/screener?launchpad=only'))).toEqual(['curve']);
  });

  it('refuses an unknown launchpad or trend value', async () => {
    const { get } = await setup([]);
    expect((await get('/discovery/screener?launchpad=maybe')).statusCode).toBe(422);
    expect((await get('/discovery/screener?volumeTrend=negative')).statusCode).toBe(422);
  });

  it('never lists simulated data: the reader only returns real rows', async () => {
    const { get } = await setup([]);
    const response = await get('/discovery/screener');
    expect(response.json()).toEqual({
      data: [],
      meta: { nextCursor: null, hasMore: false, updatedEvery: '10 min' },
    });
  });
});
