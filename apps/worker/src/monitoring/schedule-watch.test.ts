import { describe, expect, it, vi } from 'vitest';

import { createScheduleWatch } from './schedule-watch.js';

type Settings = { pools: Record<1 | 2 | 3, number>; discoveryMin: number };
const start: Settings = { pools: { 1: 30, 2: 120, 3: 600 }, discoveryMin: 10 };

function setup(reads: (Settings | Error)[]) {
  const register = vi.fn(() => Promise.resolve());
  const onError = vi.fn();
  let i = 0;
  const watch = createScheduleWatch(
    {
      readIntervals: () => {
        const next = reads[Math.min(i++, reads.length - 1)];
        return next instanceof Error ? Promise.reject(next) : Promise.resolve(next ?? start);
      },
      register,
      onError,
    },
    start,
  );
  return { watch, register, onError };
}

describe('createScheduleWatch', () => {
  it('does nothing while the settings are unchanged', async () => {
    const { watch, register } = setup([start, start]);
    expect(await watch.check()).toBe(false);
    expect(await watch.check()).toBe(false);
    expect(register).not.toHaveBeenCalled();
  });

  it('registers again once when tier 2 changes, then stays quiet', async () => {
    const changed: Settings = { pools: { 1: 30, 2: 90, 3: 600 }, discoveryMin: 10 };
    const { watch, register } = setup([changed, changed]);
    expect(await watch.check()).toBe(true);
    expect(register).toHaveBeenCalledWith({ 1: 30, 2: 90, 3: 600 }, 10);
    expect(await watch.check()).toBe(false);
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('notices a changed sweep interval', async () => {
    const { watch, register } = setup([{ ...start, discoveryMin: 5 }]);
    expect(await watch.check()).toBe(true);
    expect(register).toHaveBeenCalledWith({ 1: 30, 2: 120, 3: 600 }, 5);
  });

  it('keeps the old schedules and retries after a failed read or registration', async () => {
    const changed: Settings = { pools: { 1: 30, 2: 90, 3: 600 }, discoveryMin: 10 };
    const { watch, register, onError } = setup([new Error('db down'), changed]);
    expect(await watch.check()).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(await watch.check()).toBe(true);
    expect(register).toHaveBeenCalledTimes(1);
  });
});
