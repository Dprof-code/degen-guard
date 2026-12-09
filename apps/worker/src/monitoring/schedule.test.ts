import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';

import { registerSchedulers } from './schedule.js';

function fakeQueues() {
  const upserts: { queue: string; id: string; every: number; name: string }[] = [];
  const queue = (name: string) =>
    ({
      upsertJobScheduler: vi.fn(
        (id: string, repeat: { every: number }, template: { name: string }) => {
          upserts.push({ queue: name, id, every: repeat.every, name: template.name });
          return Promise.resolve();
        },
      ),
    }) as unknown as Queue;
  const queues = {
    maintenance: queue('maintenance'),
    'market-data': queue('market-data'),
    discovery: queue('discovery'),
  };
  return { queues: queues as never, upserts };
}

const intervals = { 1: 30, 2: 120, 3: 600 };

describe('registerSchedulers', () => {
  it('registers assign-tiers every minute and one schedule per tier and kind', async () => {
    const { queues, upserts } = fakeQueues();
    const ids = await registerSchedulers(queues, intervals);
    expect(upserts.find((u) => u.id === 'assign-tiers')).toMatchObject({
      queue: 'maintenance',
      every: 60_000,
    });
    // 5 kinds for tier 1, 4 for tier 2 (no trades), 2 for tier 3, three maintenance jobs, three sweeps.
    expect(ids).toHaveLength(3 + 3 + 5 + 4 + 2);
    expect(upserts.find((u) => u.id === 'expire-alert-events')).toMatchObject({
      queue: 'maintenance',
      every: 600_000,
    });
    expect(upserts.find((u) => u.id === 'refresh-pools:t2')).toMatchObject({
      every: 120_000,
      name: 'refresh-pools',
    });
    expect(upserts.find((u) => u.id === 'refresh-candles:t1')).toMatchObject({ every: 300_000 });
    expect(upserts.some((u) => u.id === 'refresh-trades:t2')).toBe(false);
  });

  it('uses the pool intervals from settings', async () => {
    const { queues, upserts } = fakeQueues();
    await registerSchedulers(queues, { 1: 45, 2: 90, 3: 900 });
    expect(upserts.find((u) => u.id === 'refresh-pools:t1')?.every).toBe(45_000);
    expect(upserts.find((u) => u.id === 'refresh-pools:t3')?.every).toBe(900_000);
  });

  it('uses the same ids every time, so a restart does not add schedules', async () => {
    const first = fakeQueues();
    const second = fakeQueues();
    const a = await registerSchedulers(first.queues, intervals);
    const b = await registerSchedulers(second.queues, intervals);
    expect(b).toEqual(a);
    expect(new Set(a).size).toBe(a.length);
  });
});

describe('registerSchedulers discovery', () => {
  it('sweeps Megafilter and new pools on the setting, trending every 15 minutes', async () => {
    const { queues, upserts } = fakeQueues();
    await registerSchedulers(queues, intervals, 20);
    expect(upserts.find((u) => u.id === 'sweep-megafilter')).toMatchObject({
      queue: 'discovery',
      every: 1_200_000,
    });
    expect(upserts.find((u) => u.id === 'sweep-new-pools')?.every).toBe(1_200_000);
    expect(upserts.find((u) => u.id === 'sweep-trending')?.every).toBe(900_000);
  });

  it('expires candidates every ten minutes on the maintenance queue', async () => {
    const { queues, upserts } = fakeQueues();
    await registerSchedulers(queues, intervals);
    expect(upserts.find((u) => u.id === 'expire-candidates')).toMatchObject({
      queue: 'maintenance',
      every: 600_000,
    });
  });
});
