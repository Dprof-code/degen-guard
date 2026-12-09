// A check that takes longer than the API waits answers "pending"; then we ask for the
// stored result until it is there.
import type { AnalysisResponse } from '@degenguard/validation';

import { ApiError, getAnalysis, isPending, type Pending } from './api';

const POLL_MS = 2000;
const ATTEMPTS = 30;

type Start = (mint: string) => Promise<AnalysisResponse | Pending>;

export async function waitForAnalysis(
  mint: string,
  start: Start,
  poll: Start = getAnalysis,
  pause = () => new Promise<void>((resolve) => setTimeout(resolve, POLL_MS)),
): Promise<AnalysisResponse> {
  let result = await start(mint);
  for (let attempt = 0; isPending(result) && attempt < ATTEMPTS; attempt += 1) {
    await pause();
    // "Not found" now means the job ended without a result.
    result = await poll(mint).catch((error: unknown) => {
      if (error instanceof ApiError && error.code === 'ERR_NOT_FOUND') {
        throw new ApiError('ERR_PROVIDER_UNAVAILABLE');
      }
      throw error;
    });
  }
  if (isPending(result)) throw new ApiError('ERR_PROVIDER_UNAVAILABLE');
  return result;
}
