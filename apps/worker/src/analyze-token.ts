import { collectObservations, type Providers } from '@degenguard/market-data';
import { assessToken } from '@degenguard/risk-engine';
import { stepThesis, type ThesisStep } from '@degenguard/signals';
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
  type Thesis,
} from '@degenguard/validation';

import { toAnalysisResponse } from './analysis-response.js';

type History = Parameters<typeof collectObservations>[1]['liquidityHistory'];
type Sources = Extract<
  Awaited<ReturnType<typeof collectObservations>>,
  { outcome: 'ok' }
>['sources'];

export type StoredThesis = { id: string; thesis: Thesis } | null;

export type Scored = {
  analysis: AnalysisResponse;
  positionSizeUsd: string;
  thesis: { id: string | null; step: ThesisStep };
};

export type AnalyzeDeps = {
  /** null when live data is switched off (DATA_MODE=replay). */
  providers: Providers | null;
  budgetExhausted: () => Promise<boolean>;
  readHistory: (mint: string) => Promise<History>;
  readThesis: (mint: string, isSimulated: boolean) => Promise<StoredThesis>;
  persist: (set: TokenObservationSet, sources: Sources, scored: Scored) => Promise<unknown>;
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

  const { set } = collected;
  const assessment = assessToken(set, positionSizeUsd);
  const previous = await deps.readThesis(mint, set.isSimulated);
  const step = stepThesis(previous?.thesis ?? null, { set, ...assessment });
  const analysis = toAnalysisResponse(set, collected.used, assessment, step.thesis);
  // An update goes to the stored setup; a new one gets its own row.
  const id = step.store === 'update' ? (previous?.id ?? null) : null;
  await deps.persist(set, collected.sources, { analysis, positionSizeUsd, thesis: { id, step } });
  return { outcome: 'ok', analysis };
}

export async function analyzeToken(deps: AnalyzeDeps, data: unknown): Promise<AnalysisOutcome> {
  const job = analyzeJobSchema.parse(data);
  const result = await run(deps, job.mint, job.positionSizeUsd);
  await publishOutcome(deps, job, result);
  return result;
}
