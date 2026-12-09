import type { LifecycleRow } from '@degenguard/database';
import type { CgPool } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import {
  expireCandidatesJob,
  screenCandidateJob,
  shouldPublish,
  type Analyzed,
  type AnalyzeResult,
  type ScreenDeps,
} from './screen-job.js';
import { runSweep, toSweepPools, type SweepDeps } from './sweep.js';

const NOW = new Date('2026-12-09T12:00:00Z');
const MINT = '6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx';
const SOL = 'So11111111111111111111111111111111111111112';

const cgPool = (over: {
  address: string;
  base?: string | null;
  reserve?: string | null;
  volume24h?: string | null;
  created?: string | null;
  name?: string | null;
}): CgPool => ({
  attributes: {
    address: over.address,
    name: over.name ?? 'SYM / SOL',
    base_token_price_usd: '1',
    quote_token_price_usd: '100',
    reserve_in_usd: over.reserve === undefined ? '50000' : over.reserve,
    fdv_usd: null,
    market_cap_usd: null,
    pool_created_at: over.created === undefined ? '2026-12-08T00:00:00Z' : over.created,
    price_change_percentage: null,
    volume_usd: {
      m5: null,
      m15: null,
      m30: null,
      h1: null,
      h6: null,
      h24: over.volume24h === undefined ? '90000' : over.volume24h,
    },
    transactions: null,
  },
  relationships: {
    base_token: over.base === null ? null : { data: { id: `solana_${over.base ?? MINT}` } },
    quote_token: { data: { id: `solana_${SOL}` } },
    dex: { data: { id: 'raydium' } },
  },
});

describe('toSweepPools', () => {
  it('makes one row per token, keeping its deepest pool', () => {
    const rows = toSweepPools([
      cgPool({ address: 'a', reserve: '30000' }),
      cgPool({ address: 'b', reserve: '80000' }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      poolAddress: 'b',
      mint: MINT,
      symbol: 'SYM',
      dexId: 'raydium',
    });
  });

  it('skips pools with no base token or a SOL base, and keeps missing figures as null', () => {
    const rows = toSweepPools([
      cgPool({ address: 'a', base: null }),
      cgPool({ address: 'b', base: SOL }),
      cgPool({ address: 'c', reserve: null, volume24h: 'nope', created: null }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ liquidityUsd: null, volume24hUsd: null, poolCreatedAt: null });
  });
});

function sweepDeps(over: Partial<SweepDeps> = {}) {
  const queued: string[] = [];
  const recorded: { source: string; count: number }[] = [];
  const deps: SweepDeps = {
    fetch: () => Promise.resolve([cgPool({ address: 'a' })]),
    governorMode: () => Promise.resolve('normal'),
    record: (pools, source) => {
      recorded.push({ source, count: pools.length });
      return Promise.resolve(
        pools.map((p) => ({ id: `id-${p.mint}`, mint: p.mint, state: 'DISCOVERED' as const })),
      );
    },
    enqueueScreen: (id) => Promise.resolve(void queued.push(id)),
    now: () => NOW,
    ...over,
  };
  return { deps, queued, recorded };
}

describe('runSweep', () => {
  it('records what it found and queues each candidate for screening', async () => {
    const { deps, queued, recorded } = sweepDeps();
    expect(await runSweep(deps, 'megafilter', 10)).toEqual({ status: 'done', seen: 1, queued: 1 });
    expect(recorded).toEqual([{ source: 'megafilter', count: 1 }]);
    expect(queued).toEqual([`id-${MINT}`]);
  });

  it('leaves analyzed and published candidates to monitoring', async () => {
    const { deps, queued } = sweepDeps({
      record: (pools) =>
        Promise.resolve(
          pools.map((p) => ({ id: p.mint, mint: p.mint, state: 'PUBLISHED' as const })),
        ),
    });
    expect(await runSweep(deps, 'megafilter', 10)).toEqual({ status: 'done', seen: 1, queued: 0 });
    expect(queued).toEqual([]);
  });

  it('does nothing when the provider fails', async () => {
    const { deps, recorded } = sweepDeps({ fetch: () => Promise.resolve(null) });
    expect(await runSweep(deps, 'new_pools', 10)).toEqual({ status: 'failed' });
    expect(recorded).toEqual([]);
  });

  it('stops at 95 % of the budget and halves the rate from 70 %', async () => {
    const stopped = sweepDeps({ governorMode: () => Promise.resolve('reduced') });
    expect(await runSweep(stopped.deps, 'megafilter', 10)).toEqual({
      status: 'skipped',
      reason: 'governor',
    });

    // Factor 2 runs on every second interval.
    const on = new Date(Math.floor(NOW.getTime() / 600_000) * 600_000);
    const parity = Math.floor(on.getTime() / 600_000) % 2;
    const runs = async (at: Date) =>
      (
        await runSweep(
          sweepDeps({ governorMode: () => Promise.resolve('slow'), now: () => at }).deps,
          'megafilter',
          10,
        )
      ).status;
    const even = parity === 0 ? on : new Date(on.getTime() + 600_000);
    const odd = new Date(even.getTime() + 600_000);
    expect(await runs(even)).toBe('done');
    expect(await runs(odd)).toBe('skipped');
  });
});

const score = (value: number | null, label: string) => ({ value, confidence: { label } });
const analysis = (over: Partial<Analyzed> = {}): Analyzed => ({
  scores: { entry: score(70, 'medium'), safety: score(80, 'high') },
  flags: [],
  ...over,
});

function screenDeps(over: Partial<ScreenDeps> = {}) {
  const states: { state: string; reasons: string[] }[] = [];
  const claims: string[] = [];
  const released: string[] = [];
  const analyzed: string[] = [];
  let outcome: AnalyzeResult = { outcome: 'ok', analysis: analysis() };
  const deps: ScreenDeps = {
    readCandidate: (id) =>
      Promise.resolve({
        id,
        state: 'DISCOVERED',
        liquidityUsd: { toString: () => '50000' },
        volume24hUsd: { toString: () => '90000' },
        poolCreatedAt: new Date('2026-12-08T00:00:00Z'),
        token: { mint: MINT },
      }),
    setState: (_id, state, reasons) => Promise.resolve(void states.push({ state, reasons })),
    governorMode: () => Promise.resolve('normal'),
    dailyCap: () => Promise.resolve(200),
    claimSlot: (id) => {
      claims.push(id);
      return Promise.resolve(true);
    },
    releaseSlot: (id) => Promise.resolve(void released.push(id)),
    analyze: (mint) => {
      analyzed.push(mint);
      return Promise.resolve(outcome);
    },
    now: () => NOW,
    ...over,
  };
  return {
    deps,
    states,
    claims,
    released,
    analyzed,
    setOutcome: (next: AnalyzeResult) => {
      outcome = next;
    },
  };
}

describe('shouldPublish', () => {
  it('needs both scores and at least medium confidence on each', () => {
    expect(shouldPublish(analysis())).toBe(true);
    expect(
      shouldPublish(
        analysis({ scores: { entry: score(null, 'high'), safety: score(80, 'high') } }),
      ),
    ).toBe(false);
    expect(
      shouldPublish(
        analysis({ scores: { entry: score(70, 'high'), safety: score(null, 'high') } }),
      ),
    ).toBe(false);
    expect(
      shouldPublish(analysis({ scores: { entry: score(70, 'low'), safety: score(80, 'high') } })),
    ).toBe(false);
    expect(
      shouldPublish(analysis({ scores: { entry: score(70, 'medium'), safety: score(80, 'low') } })),
    ).toBe(false);
  });
});

describe('screenCandidateJob', () => {
  const run = (deps: ScreenDeps) => screenCandidateJob(deps, { candidateId: 'c1' });

  it('rejects a candidate that fails the screen, with reasons, and spends nothing', async () => {
    const s = screenDeps({
      readCandidate: (id) =>
        Promise.resolve({
          id,
          state: 'DISCOVERED',
          liquidityUsd: { toString: () => '5000' },
          volume24hUsd: null,
          poolCreatedAt: new Date('2026-12-08T00:00:00Z'),
          token: { mint: MINT },
        }),
    });
    expect(await run(s.deps)).toEqual({
      status: 'rejected',
      reasons: ['LIQUIDITY_BELOW_MIN', 'VOLUME_UNKNOWN'],
    });
    expect(s.states).toEqual([
      { state: 'REJECTED', reasons: ['LIQUIDITY_BELOW_MIN', 'VOLUME_UNKNOWN'] },
    ]);
    expect(s.claims).toEqual([]);
    expect(s.analyzed).toEqual([]);
  });

  it('qualifies, analyzes and publishes a good candidate', async () => {
    const s = screenDeps();
    expect(await run(s.deps)).toEqual({ status: 'published' });
    expect(s.states.map((x) => x.state)).toEqual(['QUALIFIED', 'PUBLISHED']);
    expect(s.analyzed).toEqual([MINT]);
  });

  it('keeps an analyzed candidate unpublished when confidence is low', async () => {
    const s = screenDeps();
    s.setOutcome({
      outcome: 'ok',
      analysis: analysis({ scores: { entry: score(70, 'low'), safety: score(80, 'high') } }),
    });
    expect(await run(s.deps)).toEqual({ status: 'analyzed' });
    expect(s.states.at(-1)?.state).toBe('ANALYZED');
  });

  it('rejects a honeypot found by the analysis', async () => {
    const s = screenDeps();
    s.setOutcome({ outcome: 'ok', analysis: analysis({ flags: [{ code: 'HONEYPOT' }] }) });
    expect(await run(s.deps)).toEqual({ status: 'rejected', reasons: ['HONEYPOT'] });
  });

  it('stays qualified without analyzing when the daily cap is used up', async () => {
    const s = screenDeps({ claimSlot: () => Promise.resolve(false) });
    expect(await run(s.deps)).toEqual({ status: 'qualified', analysis: 'cap_reached' });
    expect(s.analyzed).toEqual([]);
  });

  it('stays qualified without analyzing when the governor says no', async () => {
    const s = screenDeps({ governorMode: () => Promise.resolve('restricted') });
    expect(await run(s.deps)).toEqual({ status: 'qualified', analysis: 'paused' });
    expect(s.claims).toEqual([]);
  });

  it('gives the slot back when the analysis could not run', async () => {
    const s = screenDeps();
    s.setOutcome({ outcome: 'unavailable' });
    expect(await run(s.deps)).toEqual({ status: 'qualified', analysis: 'failed' });
    expect(s.released).toEqual(['c1']);
  });

  it('rejects a token the provider has no pool for, keeping the slot used', async () => {
    const s = screenDeps();
    s.setOutcome({ outcome: 'not_supported' });
    expect(await run(s.deps)).toEqual({ status: 'rejected', reasons: ['NOT_SUPPORTED'] });
    expect(s.released).toEqual([]);
  });

  it('leaves analyzed candidates and unknown ids alone', async () => {
    const analyzedAlready = screenDeps({
      readCandidate: (id) =>
        Promise.resolve({
          id,
          state: 'PUBLISHED',
          liquidityUsd: null,
          volume24hUsd: null,
          poolCreatedAt: null,
          token: { mint: MINT },
        }),
    });
    expect(await run(analyzedAlready.deps)).toEqual({
      status: 'skipped',
      reason: 'already_analyzed',
    });
    const unknown = screenDeps({ readCandidate: () => Promise.resolve(null) });
    expect(await run(unknown.deps)).toEqual({ status: 'skipped', reason: 'unknown_candidate' });
  });
});

describe('expireCandidatesJob', () => {
  const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
  const row = (over: Partial<LifecycleRow>): LifecycleRow => ({
    id: 'r1',
    state: 'PUBLISHED',
    stateChangedAt: hoursAgo(20),
    failingSince: null,
    liquidityUsd: '50000',
    volume24hUsd: '90000',
    poolCreatedAt: hoursAgo(48),
    fromSnapshot: true,
    observedAt: hoursAgo(0.1),
    ...over,
  });
  const run = async (rows: LifecycleRow[]) => {
    const log = { expired: [] as string[], failing: [] as [string, Date | null][] };
    const result = await expireCandidatesJob({
      readRows: () => Promise.resolve(rows),
      setFailing: (id, since) => Promise.resolve(void log.failing.push([id, since])),
      expire: (id) => Promise.resolve(void log.expired.push(id)),
      now: () => NOW,
    });
    return { result, log };
  };

  it('leaves a passing candidate alone', async () => {
    const { result, log } = await run([row({})]);
    expect(result).toEqual({ expired: 0, failing: 0 });
    expect(log).toEqual({ expired: [], failing: [] });
  });

  it('starts the clock when liquidity falls under the limit, then expires after six hours', async () => {
    const low = { liquidityUsd: '9000' };
    const start = await run([row(low)]);
    expect(start.log.failing).toEqual([['r1', NOW]]);
    const early = await run([row({ ...low, failingSince: hoursAgo(5) })]);
    expect(early.result.expired).toBe(0);
    const late = await run([row({ ...low, failingSince: hoursAgo(6) })]);
    expect(late.log.expired).toEqual(['r1']);
  });

  it('counts figures older than six hours as failing, not as a pass', async () => {
    const { log } = await run([row({ observedAt: hoursAgo(7), failingSince: hoursAgo(6) })]);
    expect(log.expired).toEqual(['r1']);
  });

  it('clears the clock when the figures recover', async () => {
    const { log } = await run([row({ failingSince: hoursAgo(3) })]);
    expect(log.failing).toEqual([['r1', null]]);
  });

  it('expires a rejected candidate six hours after its rejection', async () => {
    const { log } = await run([
      row({ id: 'old', state: 'REJECTED', stateChangedAt: hoursAgo(6), liquidityUsd: '1' }),
      row({ id: 'new', state: 'REJECTED', stateChangedAt: hoursAgo(2), liquidityUsd: '1' }),
    ]);
    expect(log.expired).toEqual(['old']);
  });
});
