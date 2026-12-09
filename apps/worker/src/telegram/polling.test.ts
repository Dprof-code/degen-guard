import type { TelegramUpdate } from '@degenguard/validation';
import { describe, expect, it, vi } from 'vitest';

import { TelegramApiError, type TelegramClient } from './client.js';
import { runPolling } from './polling.js';

const update = (id: number): TelegramUpdate => ({ update_id: id });

function setup(
  script: (
    call: number,
    offset: number,
  ) => Promise<{ updates: TelegramUpdate[]; lastId: number | null }>,
) {
  const abort = new AbortController();
  let calls = 0;
  const offsets: number[] = [];
  const client: TelegramClient = {
    getUpdates: (offset) => {
      offsets.push(offset);
      calls += 1;
      return script(calls, offset);
    },
    sendMessage: () => Promise.resolve(),
    deleteWebhook: vi.fn(() => Promise.resolve()),
  };
  const handled: number[] = [];
  const saved: number[] = [];
  const sleeps: number[] = [];
  const deps = {
    client,
    handle: (u: TelegramUpdate) => {
      handled.push(u.update_id);
      return Promise.resolve();
    },
    loadOffset: () => Promise.resolve(5),
    saveOffset: (o: number) => {
      saved.push(o);
      return Promise.resolve();
    },
    log: vi.fn(),
    sleep: (ms: number) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  };
  return { abort, deps, offsets, handled, saved, sleeps, client };
}

describe('runPolling', () => {
  it('clears the webhook, starts at the saved offset and moves past what it handled', async () => {
    const s = setup((call) => {
      if (call === 1) return Promise.resolve({ updates: [update(5), update(6)], lastId: 6 });
      s.abort.abort();
      return Promise.resolve({ updates: [], lastId: null });
    });
    await runPolling(s.deps, s.abort.signal);
    expect(s.client.deleteWebhook).toHaveBeenCalledTimes(1);
    expect(s.offsets).toEqual([5, 7]);
    expect(s.handled).toEqual([5, 6]);
    expect(s.saved).toEqual([7]);
  });

  it('keeps going when one update fails to handle', async () => {
    const s = setup((call) => {
      if (call === 1) return Promise.resolve({ updates: [update(1), update(2)], lastId: 2 });
      s.abort.abort();
      return Promise.resolve({ updates: [], lastId: null });
    });
    s.deps.handle = (u) => {
      s.handled.push(u.update_id);
      return u.update_id === 1 ? Promise.reject(new Error('boom')) : Promise.resolve();
    };
    await runPolling(s.deps, s.abort.signal);
    expect(s.handled).toEqual([1, 2]);
    expect(s.saved).toEqual([3]);
  });

  it('waits longer after each failure and starts again after a success', async () => {
    const s = setup((call) => {
      if (call <= 3) return Promise.reject(new TelegramApiError('getUpdates', 502, 'bad gateway'));
      if (call === 4) return Promise.resolve({ updates: [], lastId: null });
      if (call === 5) return Promise.reject(new TelegramApiError('getUpdates', 502, 'bad gateway'));
      s.abort.abort();
      return Promise.resolve({ updates: [], lastId: null });
    });
    await runPolling(s.deps, s.abort.signal);
    expect(s.sleeps).toEqual([2_000, 4_000, 8_000, 2_000]);
  });

  it('obeys a retry wait from Telegram', async () => {
    const s = setup((call) => {
      if (call === 1)
        return Promise.reject(new TelegramApiError('getUpdates', 429, 'slow down', 9));
      s.abort.abort();
      return Promise.resolve({ updates: [], lastId: null });
    });
    await runPolling(s.deps, s.abort.signal);
    expect(s.sleeps).toEqual([9_000]);
  });

  it('carries on if clearing the webhook fails', async () => {
    const s = setup(() => {
      s.abort.abort();
      return Promise.resolve({ updates: [], lastId: null });
    });
    s.client.deleteWebhook = () => Promise.reject(new Error('nope'));
    await runPolling(s.deps, s.abort.signal);
    expect(s.offsets).toEqual([5]);
  });
});
