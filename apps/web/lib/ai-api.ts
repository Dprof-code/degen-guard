// Explanation call to /api/v1/ai/explain (TDD §6.10).
import { explainResponseSchema, type ExplainRequest, type Insight } from '@degenguard/validation';

import { call } from './http';

export type { Insight };

export const explainSubject = (request: ExplainRequest) =>
  call('POST', '/api/v1/ai/explain', explainResponseSchema, request);
