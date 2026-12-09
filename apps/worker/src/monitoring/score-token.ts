import {
  buildObservationSet,
  FRESHNESS_S,
  quoteExit,
  selectPrimaryPool,
  sourceRefs,
  type ExitQuotes,
  type PersistPiece,
} from '@degenguard/market-data';
import { scoreJobSchema } from '@degenguard/validation';
import type { RefreshKind } from '@degenguard/shared';

import { assessAndPersist, type AnalyzeDeps } from '../analyze-token.js';
import type { SourcesCache } from './refresh.js';

export type ScoreTokenDeps = Pick<AnalyzeDeps, 'readHistory' | 'readThesis' | 'persist'> &
  SourcesCache & {
    exitQuotes: ExitQuotes | null;
    /** Starts a full analysis when nothing is cached for the token. */
    enqueueAnalyze: (mint: string) => Promise<unknown>;
    /** Asks for the system risk rules to run on what was just scored. */
    enqueueEvaluate: (mint: string, confirming: boolean) => Promise<unknown>;
    /** Asks for the token's user alerts to be evaluated. */
    enqueueUserAlerts: (mint: string) => Promise<unknown>;
    now: () => Date;
  };

// Which stored rows each kind of refresh has new values for.
const PIECES: Record<RefreshKind, PersistPiece[]> = {
  pools: ['pools', 'token'],
  candles: ['candles'],
  trades: [],
  info: ['token', 'security'],
  holders: ['holders'],
};

export type ScoreOutcome = 'scored' | 'needs_analysis' | 'unsupported';

/** Scores a monitored token again from its cached responses (MONITORING §5). */
export async function scoreToken(deps: ScoreTokenDeps, data: unknown): Promise<ScoreOutcome> {
  const { mint, fresh, confirm } = scoreJobSchema.parse(data);
  const sources = await deps.readSources(mint);
  if (!sources) {
    await deps.enqueueAnalyze(mint);
    return 'needs_analysis';
  }
  const now = deps.now();
  const pieces = new Set<PersistPiece>(fresh.flatMap((kind) => PIECES[kind]));

  sources.liquidityHistory = await deps.readHistory(mint);

  // A quote older than a minute is stale (SCORING §2), so it is taken again.
  const quoted = sources.exit.estimate ? Date.parse(sources.exit.estimate.observedAt) : null;
  const primary = selectPrimaryPool(mint, sources.pools.data);
  if (
    deps.exitQuotes &&
    primary &&
    (quoted === null || now.getTime() - quoted > FRESHNESS_S.exitQuote * 1000)
  ) {
    const market = sources.pool?.data.attributes ?? primary.pool.attributes;
    const quote = await quoteExit(
      deps.exitQuotes,
      {
        mint,
        priceUsd: market.base_token_price_usd ?? null,
        decimals:
          sources.mintSecurity?.decimals ?? sources.token?.data.data.attributes.decimals ?? null,
      },
      sources.exit.sizeUsd,
    );
    // A failed quote keeps the old one, which then shows as stale rather than as zero.
    if (quote.estimate) {
      sources.exit = { sizeUsd: sources.exit.sizeUsd, ...quote };
      pieces.add('exit');
      // Keep the quote so the next score does not ask again within a minute.
      await deps.writeSources(mint, sources);
    }
  }

  const set = buildObservationSet(mint, sources, now);
  if (!set) return 'unsupported';
  await assessAndPersist(deps, {
    mint,
    set,
    sources,
    used: sourceRefs(sources),
    positionSizeUsd: sources.exit.sizeUsd,
    only: pieces,
  });
  await deps.enqueueEvaluate(mint, confirm);
  await deps.enqueueUserAlerts(mint);
  return 'scored';
}
