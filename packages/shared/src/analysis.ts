// What the API and the worker agree on for `analyze-token`.

export const ANALYZE_JOB = 'analyze-token';
/** TDD C7. */
export const DEFAULT_POSITION_SIZE_USD = '500';
/** A result younger than this is served again (TDD §6.5). */
export const ANALYSIS_CACHE_S = 60;
/** How long the last good result can still be read by mint. */
export const ANALYSIS_LATEST_S = 86_400;

export const analysisKeys = {
  result: (mint: string, positionSizeUsd: string) =>
    `degenguard:analysis:result:${mint}:${positionSizeUsd}`,
  latest: (mint: string) => `degenguard:analysis:latest:${mint}`,
  pending: (mint: string) => `degenguard:analysis:pending:${mint}`,
};
