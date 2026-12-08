import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runEvery } from './every.js';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('runEvery', () => {
  it('runs now, then hourly, and survives a failure', async () => {
    const task = vi.fn(() => Promise.reject(new Error('database down')));
    const onError = vi.fn();

    const stop = runEvery(3_600_000, task, onError);
    await vi.advanceTimersByTimeAsync(7_200_000);
    stop();
    await vi.advanceTimersByTimeAsync(7_200_000);

    expect(task).toHaveBeenCalledTimes(3);
    expect(onError).toHaveBeenCalledTimes(3);
  });
});
