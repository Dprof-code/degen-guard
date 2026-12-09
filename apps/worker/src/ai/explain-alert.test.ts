import { AiQuotaError, AiUnavailableError, type Explained } from '@degenguard/ai';
import type { AlertEventSource } from '@degenguard/database';
import { describe, expect, it, vi } from 'vitest';

import { explainAlertJob, type ExplainAlertDeps } from './explain-alert.js';

const ID = '0193a000-0000-7000-8000-000000000001';
const source: AlertEventSource = {
  eventId: ID,
  tokenId: 't',
  mint: 'm',
  isSimulated: false,
  input: {
    title: 'Liquidity is falling',
    plainSummary: 'It fell.',
    severity: 'high',
    ruleCode: 'R_LIQ_DROP_FAST',
    detectedAt: '2026-12-09T14:17:00.000Z',
    sourceObservedAt: null,
    evidence: { liquidity: { before: 182400, after: 98500 } },
    symbol: 'DRAIN',
    scores: { entry: 40, safety: 52, exitability: null },
    flags: [],
  },
};
const explained: Explained = {
  body: {
    summary: 's',
    whatChanged: [],
    whyItMatters: 'w',
    whatToCheck: [],
    uncertainty: 'u',
    evidenceRefs: ['event.title'],
  },
  origin: 'model',
  model: 'claude-haiku-5-5',
  promptVersion: 'explain-v1',
  evidenceHash: 'h',
  inputTokens: 1,
  outputTokens: 1,
};

const setup = (over: Partial<ExplainAlertDeps> = {}) => {
  const save = vi.fn().mockResolvedValue(undefined);
  const explain = vi.fn().mockResolvedValue(explained);
  const deps: ExplainAlertDeps = {
    readSource: () => Promise.resolve(source),
    hasInsight: () => Promise.resolve(false),
    explain,
    save,
    enabled: () => Promise.resolve(true),
    ...over,
  };
  return { deps, save, explain };
};

describe('explainAlertJob', () => {
  it('explains the event and stores the answer', async () => {
    const { deps, save, explain } = setup();
    expect(await explainAlertJob(deps, { alertEventId: ID })).toEqual({
      status: 'explained',
      origin: 'model',
    });
    expect(explain).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledWith(source, explained);
  });

  it('asks nobody when AI is off (test 6: the alert itself is untouched)', async () => {
    const { deps, save, explain } = setup({ enabled: () => Promise.resolve(false) });
    expect(await explainAlertJob(deps, { alertEventId: ID })).toEqual({ status: 'disabled' });
    expect(explain).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('reuses a stored answer for the same evidence', async () => {
    const { deps, explain } = setup({ hasInsight: () => Promise.resolve(true) });
    expect(await explainAlertJob(deps, { alertEventId: ID })).toEqual({ status: 'cached' });
    expect(explain).not.toHaveBeenCalled();
  });

  it('skips a missing event, and skips quietly over budget or when the provider is down', async () => {
    expect(
      await explainAlertJob(setup({ readSource: () => Promise.resolve(null) }).deps, {
        alertEventId: ID,
      }),
    ).toEqual({ status: 'missing' });
    for (const error of [new AiQuotaError('q'), new AiUnavailableError('u')]) {
      const { deps, save } = setup({ explain: () => Promise.reject(error) });
      expect(await explainAlertJob(deps, { alertEventId: ID })).toEqual({ status: 'skipped' });
      expect(save).not.toHaveBeenCalled();
    }
  });

  it('lets an unexpected error retry the job', async () => {
    const { deps } = setup({ explain: () => Promise.reject(new Error('boom')) });
    await expect(explainAlertJob(deps, { alertEventId: ID })).rejects.toThrow('boom');
  });

  it('refuses job data that is not an event id', async () => {
    await expect(explainAlertJob(setup().deps, { alertEventId: 'x' })).rejects.toThrow();
  });
});
