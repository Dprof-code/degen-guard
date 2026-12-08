import { HEARTBEAT_KEY } from '@degenguard/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startHeartbeat } from './heartbeat.js';

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-08T12:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('startHeartbeat', () => {
  it('writes immediately and every 15 s until stopped', async () => {
    const set = vi.fn(() => Promise.resolve('OK'));

    const stop = startHeartbeat({ set }, () => undefined);
    await vi.advanceTimersByTimeAsync(30_000);
    stop();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(set.mock.calls).toEqual([
      [HEARTBEAT_KEY, '2026-12-08T12:00:00.000Z'],
      [HEARTBEAT_KEY, '2026-12-08T12:00:15.000Z'],
      [HEARTBEAT_KEY, '2026-12-08T12:00:30.000Z'],
    ]);
  });

  it('reports a failed write and keeps beating', async () => {
    const onError = vi.fn();

    const stop = startHeartbeat({ set: () => Promise.reject(new Error('down')) }, onError);
    await vi.advanceTimersByTimeAsync(15_000);
    stop();

    expect(onError).toHaveBeenCalledTimes(2);
  });
});
