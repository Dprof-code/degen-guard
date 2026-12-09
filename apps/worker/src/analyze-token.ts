import { collectObservations, type Providers } from '@degenguard/market-data';
import {
  ANALYSIS_CACHE_S,
  ANALYSIS_LATEST_S,
  analysisKeys,
  type TokenObservationSet,
} from '@degenguard/shared';
import {
  analyzeJobSchema,
  type AnalysisOutcome,
  type AnalysisResponse,
} from '@degenguard/validation';

import { toAnalysisResponse } from './analysis-response.js';

type History = Parameters<typeof collectObservations>[1]['liquidityHistory'];
type Sources = Extract<
  Awaited<ReturnType<typeof collectObservations>>,
  { outcome: 'ok' }
>['sources'];

export type AnalyzeDeps = {
  /** null when live data is switched off (DATA_MODE=replay). */
  providers: Providers | null;
  budgetExhausted: () => Promise<boolean>;
  readHistory: (mint: string) => Promise<History>;
  persist: (
    set: TokenObservationSet,
    sources: Sources,
    scored: { analysis: AnalysisResponse; positionSizeUsd: string },
  ) => Promise<unknown>;
  store: (key: string, value: string, ttlSeconds: number) => Promise<unknown>;
  remove: (key: string) => Promise<unknown>;
};

// Short for failures, so the next request tries again soon.
const RETRY_AFTER_S = 10;

/** Records how a request ended, for the API call that is waiting on it. */
export async function publishOutcome(
  deps: Pick<AnalyzeDeps, 'store' | 'remove'>,
  job: { mint: string; positionSizeUsd: string },
  result: AnalysisOutcome,
) {
  const cacheable = result.outcome === 'ok' || result.outcome === 'not_supported';
  const value = JSON.stringify(result);
  if (result.outcome === 'ok') {
    await deps.store(analysisKeys.latest(job.mint), value, ANALYSIS_LATEST_S);
  }
  await deps.store(
    analysisKeys.result(job.mint, job.positionSizeUsd),
    value,
    cacheable ? ANALYSIS_CACHE_S : RETRY_AFTER_S,
  );
  await deps.remove(analysisKeys.pending(job.mint));
}

async function run(
  deps: AnalyzeDeps,
  mint: string,
  positionSizeUsd: string,
): Promise<AnalysisOutcome> {
  if (!deps.providers) return { outcome: 'unavailable' };
  if (await deps.budgetExhausted()) return { outcome: 'budget_exhausted' };

  const collected = await collectObservations(deps.providers, {
    mint,
    positionSizeUsd,
    liquidityHistory: await deps.readHistory(mint),
  });
  if (collected.outcome !== 'ok') return collected;

  const analysis = toAnalysisResponse(collected.set, collected.used, positionSizeUsd);
  await deps.persist(collected.set, collected.sources, { analysis, positionSizeUsd });
  return { outcome: 'ok', analysis };
}

export async function analyzeToken(deps: AnalyzeDeps, data: unknown): Promise<AnalysisOutcome> {
  const job = analyzeJobSchema.parse(data);
  const result = await run(deps, job.mint, job.positionSizeUsd);
  await publishOutcome(deps, job, result);
  return result;
}
