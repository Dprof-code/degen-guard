import type { ExitQuotes, PersistPiece, Sources } from '@degenguard/market-data';
import { describe, expect, it, vi } from 'vitest';

import type { Scored } from '../analyze-token.js';
import { scoreToken, type ScoreTokenDeps } from './score-token.js';
import { mintOf, NOW, sourcesFor } from './test-support.js';

const A = mintOf('A');

function setup(options: { sources?: Sources | null; exitQuotes?: ExitQuotes | null } = {}) {
  const calls: { only: ReadonlySet<PersistPiece> | undefined; scored: Scored }[] = [];
  const written: Sources[] = [];
  const analyzed: string[] = [];
  const evaluated: [string, boolean][] = [];
  const alertsAsked: string[] = [];
  const deps: ScoreTokenDeps = {
    readSources: () =>
      Promise.resolve(options.sources === undefined ? sourcesFor(A, ['a1']) : options.sources),
    writeSources: (_mint, sources) => Promise.resolve(written.push(sources)),
    readHistory: () => Promise.resolve([{ at: NOW.toISOString(), liquidityUsd: '1000' }]),
    readThesis: () => Promise.resolve(null),
    persist: (_set, _sources, scored) => Promise.resolve(calls.push({ only: scored.only, scored })),
    exitQuotes: options.exitQuotes ?? null,
    enqueueAnalyze: (mint) => Promise.resolve(analyzed.push(mint)),
    enqueueEvaluate: (mint, confirming) => Promise.resolve(evaluated.push([mint, confirming])),
    enqueueUserAlerts: (mint) => Promise.resolve(alertsAsked.push(mint)),
    now: () => NOW,
  };
  return { deps, calls, written, analyzed, evaluated, alertsAsked };
}

describe('scoreToken', () => {
  it('asks for a full analysis when nothing is cached', async () => {
    const { deps, calls, analyzed } = setup({ sources: null });
    expect(await scoreToken(deps, { mint: A, fresh: ['pools'] })).toBe('needs_analysis');
    expect(analyzed).toEqual([A]);
    expect(calls).toEqual([]);
  });

  it('scores from the cache and stores only what the refresh fetched', async () => {
    const { deps, calls } = setup();
    expect(await scoreToken(deps, { mint: A, fresh: ['pools'] })).toBe('scored');
    expect([...(calls[0]?.only ?? [])].sort()).toEqual(['pools', 'token']);
    expect(Object.keys(calls[0]?.scored.analysis.scores ?? {}).sort()).toEqual([
      'entry',
      'exitability',
      'safety',
    ]);
  });

  it('asks for the risk rules to run after scoring, and says when it was a confirmation', async () => {
    const { deps, evaluated } = setup();
    await scoreToken(deps, { mint: A, fresh: ['pools'] });
    await scoreToken(deps, { mint: A, fresh: ['pools'], confirm: true });
    expect(evaluated).toEqual([
      [A, false],
      [A, true],
    ]);
  });

  it('asks for the user alerts of the token to be evaluated after scoring', async () => {
    const { deps, alertsAsked } = setup();
    await scoreToken(deps, { mint: A, fresh: ['pools'] });
    expect(alertsAsked).toEqual([A]);
  });

  it('does not evaluate a token it could not score', async () => {
    const { deps, evaluated } = setup({ sources: null });
    await scoreToken(deps, { mint: A, fresh: ['pools'] });
    expect(evaluated).toEqual([]);
  });

  it('writes nothing for trades, which only feed the scores', async () => {
    const { deps, calls } = setup();
    await scoreToken(deps, { mint: A, fresh: ['trades'] });
    expect([...(calls[0]?.only ?? [])]).toEqual([]);
  });

  it('merges the pieces of several kinds', async () => {
    const { deps, calls } = setup();
    await scoreToken(deps, { mint: A, fresh: ['candles', 'holders'] });
    expect([...(calls[0]?.only ?? [])].sort()).toEqual(['candles', 'holders']);
  });

  it('takes a new sell quote when the last one is over a minute old, and stores it', async () => {
    const estimate = vi.fn(() =>
      Promise.resolve({
        bucketUsd: 500,
        lossPct: 0.4,
        method: 'jupiter_quote' as const,
        observedAt: NOW.toISOString(),
      }),
    );
    const exitQuotes = {
      estimate,
      maxSizeUsd: () => Promise.resolve('5000'),
    } as unknown as ExitQuotes;
    const { deps, calls } = setup({ exitQuotes });
    await scoreToken(deps, { mint: A, fresh: ['pools'] });
    expect(estimate).toHaveBeenCalledTimes(1);
    expect(calls[0]?.only?.has('exit')).toBe(true);
  });

  it('keeps a fresh quote instead of asking again', async () => {
    const sources = sourcesFor(A, ['a1']);
    sources.exit = {
      sizeUsd: '500',
      estimate: {
        bucketUsd: 500,
        lossPct: 1,
        method: 'jupiter_quote',
        observedAt: new Date(NOW.getTime() - 20_000).toISOString(),
      },
      maxSizeUsd: '5000',
    };
    const estimate = vi.fn();
    const exitQuotes = { estimate, maxSizeUsd: vi.fn() } as unknown as ExitQuotes;
    const { deps } = setup({ sources, exitQuotes });
    await scoreToken(deps, { mint: A, fresh: ['pools'] });
    expect(estimate).not.toHaveBeenCalled();
  });

  it('rejects a job that is not an ID and a kind', async () => {
    const { deps } = setup();
    await expect(scoreToken(deps, { mint: A, fresh: [] })).rejects.toThrow();
    await expect(scoreToken(deps, { mint: A, fresh: ['nonsense'] })).rejects.toThrow();
  });
});
