import { describe, expect, it, vi } from 'vitest';

import { createMemoryUsageStore } from './memory-usage-store.js';
import { persistUsage } from './persistence.js';

const call = { calls: 1, credits: 1, errors: 0, rateLimited: 0 };

describe('persistUsage', () => {
  it('saves yesterday and today with their totals', async () => {
    const { store } = createMemoryUsageStore();
    await store.add('2026-12-07', call);
    await store.add('2026-12-08', call);
    await store.add('2026-12-08', call);
    const save = vi.fn(() => Promise.resolve());

    await persistUsage(store, save, Date.parse('2026-12-08T00:30:00Z'));

    expect(save.mock.calls).toEqual([
      ['2026-12-07', call],
      ['2026-12-08', { calls: 2, credits: 2, errors: 0, rateLimited: 0 }],
    ]);
  });

  it('writes nothing for days without calls', async () => {
    const save = vi.fn(() => Promise.resolve());

    await persistUsage(createMemoryUsageStore().store, save, Date.parse('2026-12-08T12:00:00Z'));

    expect(save).not.toHaveBeenCalled();
  });
});
