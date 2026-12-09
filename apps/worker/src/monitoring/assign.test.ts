import { describe, expect, it, vi } from 'vitest';

import { assignTiersJob, type AssignDeps } from './assign.js';
import { NOW } from './test-support.js';

function setup(
  watchers: Awaited<ReturnType<AssignDeps['readWatchers']>>,
  caps = { 1: 10, 2: 40, 3: 30 },
) {
  const write = vi.fn(() => Promise.resolve({ added: 1, changed: 0, removed: 0 }));
  const deps: AssignDeps = {
    readWatchers: () => Promise.resolve(watchers),
    readCaps: () => Promise.resolve(caps),
    write,
    now: () => NOW,
  };
  return { deps, write };
}

describe('assignTiersJob', () => {
  it('puts a watched token in tier 2 and stores why', async () => {
    const { deps, write } = setup([{ tokenId: 't1', reasons: ['watchlist', 'alert'], users: 2 }]);
    const result = await assignTiersJob(deps);
    expect(write).toHaveBeenCalledWith(
      [{ tokenId: 't1', tier: 2, reasons: ['watchlist', 'alert'], capacityLimited: false }],
      NOW,
    );
    expect(result).toEqual({ monitored: 1, added: 1, changed: 0, removed: 0 });
  });

  it('writes an empty list when nobody watches anything, so old rows are removed', async () => {
    const { deps, write } = setup([]);
    await assignTiersJob(deps);
    expect(write).toHaveBeenCalledWith([], NOW);
  });

  it('applies the caps from settings', async () => {
    const watchers = [
      { tokenId: 'a', reasons: ['watchlist' as const], users: 3 },
      { tokenId: 'b', reasons: ['watchlist' as const], users: 1 },
    ];
    const { deps, write } = setup(watchers, { 1: 0, 2: 1, 3: 0 });
    await assignTiersJob(deps);
    expect(write).toHaveBeenCalledWith(
      [{ tokenId: 'a', tier: 2, reasons: ['watchlist'], capacityLimited: false }],
      NOW,
    );
  });
});
