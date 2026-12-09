import type { SourceRef } from '@degenguard/market-data';
import type { Assessment } from '@degenguard/risk-engine';
import type { Observed, TokenObservationSet } from '@degenguard/shared';
import type { AnalysisResponse, Thesis } from '@degenguard/validation';

type Input = { key: string; observed: Observed<unknown> };

const isObserved = (value: unknown): value is Observed<unknown> =>
  typeof value === 'object' && value !== null && 'status' in value && 'ingestedAt' in value;

/** Every observation in the set, named like the SCORING §2.2 catalogue. */
function inputs(set: TokenObservationSet): Input[] {
  return Object.entries(set).flatMap(([key, value]: [string, unknown]) => {
    if (isObserved(value)) return [{ key, observed: value }];
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
    return Object.entries(value).flatMap(([child, observed]: [string, unknown]) =>
      isObserved(observed) ? [{ key: `${key}.${child}`, observed }] : [],
    );
  });
}

export function toAnalysisResponse(
  set: TokenObservationSet,
  sources: SourceRef[],
  assessment: Assessment,
  thesis: Thesis,
): AnalysisResponse {
  const all = inputs(set);
  const asOf = Date.parse(set.asOf);
  const ages = all.flatMap(({ observed }) =>
    observed.value !== null && observed.observedAt !== null
      ? [Math.max(0, Math.round((asOf - Date.parse(observed.observedAt)) / 1000))]
      : [],
  );
  const created = set.poolCreatedAt.value;
  const { entry, safety, exitability, exit, flags, summary } = assessment;

  return {
    token: { mint: set.mint, ...set.token, isSimulated: set.isSimulated },
    primaryPool: {
      address: set.primaryPool.address,
      dex: set.primaryPool.dexId,
      dexType: set.primaryPoolDexType.value ?? 'unknown',
      quote: set.primaryPool.quoteSymbol,
      createdAt: set.primaryPool.createdAt,
    },
    market: {
      priceUsd: set.priceUsd.value,
      liquidityUsd: set.liquidityUsd.value,
      volume24hUsd: set.volumeUsd.h24.value,
      priceChange: {
        m15: set.priceChange.m15.value,
        h1: set.priceChange.h1.value,
        h6: set.priceChange.h6.value,
        h24: set.priceChange.h24.value,
      },
      fdvUsd: set.fdvUsd.value,
      poolAgeHours: created === null ? null : Math.floor((asOf - Date.parse(created)) / 3_600_000),
    },
    scores: { entry, safety, exitability },
    exit,
    flags,
    summary,
    thesis,
    references: { gtScore: set.gtScore.value, gtScoreDetails: set.gtScoreDetails.value },
    freshness: {
      oldestInputAgeSeconds: ages.length > 0 ? Math.max(...ages) : null,
      staleInputs: all.filter(({ observed }) => observed.status === 'stale').map((i) => i.key),
      updatedEvery: 'on demand',
    },
    missing: all
      .filter(({ observed }) => observed.value === null)
      .map(({ key, observed }) => ({ key, reason: observed.note ?? 'Not reported by provider' })),
    sources,
    asOf: set.asOf,
    isSimulated: set.isSimulated,
  };
}
