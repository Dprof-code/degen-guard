// Replay console calls to /api/v1/admin/replay/* (TDD §6, admin only).
import { replayRunSchema, scenarioInfoSchema } from '@degenguard/validation';
import { z } from 'zod';

import { call } from './http';

const scenariosResponse = z.object({ scenarios: z.array(scenarioInfoSchema) });
const runsResponse = z.object({ runs: z.array(replayRunSchema) });

export const listScenarios = async () =>
  (await call('GET', '/api/v1/admin/replay/scenarios', scenariosResponse)).scenarios;

export const listRuns = async () =>
  (await call('GET', '/api/v1/admin/replay/runs', runsResponse)).runs;

export const startReplay = (scenario: string, body: { speed?: number; targetUserId?: string }) =>
  call(
    'POST',
    `/api/v1/admin/replay/${encodeURIComponent(scenario)}/start`,
    z.object({ runId: z.uuid() }),
    body,
  );

export const stopReplay = (runId: string) =>
  call('POST', `/api/v1/admin/replay/${runId}/stop`, z.object({ runId: z.uuid() }));

export const purgeReplay = (runId: string) =>
  call('DELETE', `/api/v1/admin/replay/${runId}/data`, z.object({ purged: z.number().int() }));
