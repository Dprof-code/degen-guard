import type { AnalysisResponse } from '@degenguard/validation';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from './api';
import { waitForAnalysis } from './wait';

const pending = { status: 'PENDING' as const, pollUrl: '/x' };
const done = { asOf: 'now' } as AnalysisResponse;
const pause = () => Promise.resolve();

describe('waitForAnalysis', () => {
  it('asks again until the result is there', async () => {
    const poll = vi.fn().mockResolvedValueOnce(pending).mockResolvedValueOnce(done);

    await expect(waitForAnalysis('m', () => Promise.resolve(pending), poll, pause)).resolves.toBe(
      done,
    );
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the job ends without a result', () => Promise.reject(new ApiError('ERR_NOT_FOUND'))],
    ['it never finishes', () => Promise.resolve(pending)],
  ])('reports data as unavailable when %s', async (_name, poll) => {
    await expect(
      waitForAnalysis('m', () => Promise.resolve(pending), poll, pause),
    ).rejects.toMatchObject({ code: 'ERR_PROVIDER_UNAVAILABLE' });
  });
});
