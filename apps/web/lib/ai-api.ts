// Explanation call to /api/v1/ai/explain (TDD §6.10).
import {
  askResponseSchema,
  explainResponseSchema,
  type ExplainRequest,
  type Insight,
} from '@degenguard/validation';

import { call } from './http';

export type { Insight };

export const explainSubject = (request: ExplainRequest) =>
  call('POST', '/api/v1/ai/explain', explainResponseSchema, request);

export const askToken = (mint: string, question: string) =>
  call('POST', '/api/v1/ai/ask', askResponseSchema, { mint, question });

/** Plain names for the evidence keys an answer cites. Unknown keys are shown as they are. */
const KEY_WORDS: Record<string, string> = {
  'score.entry': 'Entry score',
  'score.safety': 'Safety score',
  'score.exitability': 'Exitability score',
  'market.liquidityUsd': 'Liquidity',
  'market.volume24hUsd': 'Trading volume (24 h)',
  'market.poolAgeHours': 'Pool age',
  'market.priceUsd': 'Price',
  'exit.sizeUsd': 'Size of the sell estimate',
  'exit.lossPct': 'Estimated cost of selling',
  'flags.count': 'Number of risk flags',
  'time.asOf': 'Data from',
};

export const evidenceKeyWords = (key: string): string =>
  KEY_WORDS[key] ??
  (key.startsWith('flag.')
    ? `Risk flag ${key.slice(5)}`
    : key.startsWith('label.')
      ? 'Score label'
      : key);
