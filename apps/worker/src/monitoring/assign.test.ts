import { describe, expect, it, vi } from 'vitest';

import { assignTiersJob, type AssignDeps } from './assign.js';
import { NOW } from './test-support.js';

function setup(
  watchers: Awaited<ReturnType<AssignDeps['readWatchers']>>,
  caps = { 1: 10, 2: 40, 3: 30 },
  published: string[] = [],
) {
  const write = vi.fn(() => Promise.resolve({ added: 1, changed: 0, removed: 0 }));
  const deps: AssignDeps = {
    readWatchers: () => Promise.resolve(watchers),
    readPublished: () => Promise.resolve(published),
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

describe('assignTiersJob with published discovery tokens', () => {
  it('puts a published token in tier 3 with its reason', async () => {
    const { deps, write } = setup([], { 1: 10, 2: 40, 3: 30 }, ['p1']);
    await assignTiersJob(deps);
    expect(write).toHaveBeenCalledWith(
      [{ tokenId: 'p1', tier: 3, reasons: ['discovery_published'], capacityLimited: false }],
      NOW,
    );
  });

  it('keeps the higher tier when a published token is also watched', async () => {
    const { deps, write } = setup(
      [{ tokenId: 'p1', reasons: ['watchlist'], users: 1 }],
      undefined,
      ['p1'],
    );
    await assignTiersJob(deps);
    expect(write).toHaveBeenCalledWith(
      [
        {
          tokenId: 'p1',
          tier: 2,
          reasons: ['watchlist', 'discovery_published'],
          capacityLimited: false,
        },
      ],
      NOW,
    );
  });

  it('does not monitor published tokens beyond the tier 3 cap', async () => {
    const { deps, write } = setup([], { 1: 10, 2: 40, 3: 1 }, ['a', 'b']);
    await assignTiersJob(deps);
    expect(write).toHaveBeenCalledWith(
      [{ tokenId: 'a', tier: 3, reasons: ['discovery_published'], capacityLimited: false }],
      NOW,
    );
  });
});

describe('assignTiersJob with positions', () => {
  it('puts a token in an open position in tier 1', async () => {
    const { deps, write } = setup([
      { tokenId: 'p', reasons: ['position'], users: 1, positionValueUsd: 500 },
    ]);
    await assignTiersJob(deps);
    expect(write).toHaveBeenCalledWith(
      [{ tokenId: 'p', tier: 1, reasons: ['position'], capacityLimited: false }],
      NOW,
    );
  });

  it('keeps the largest positions in tier 1 when it is full, and drops the rest to tier 2', async () => {
    const { deps, write } = setup(
      [
        { tokenId: 'small', reasons: ['position'], users: 1, positionValueUsd: 100 },
        { tokenId: 'big', reasons: ['position'], users: 1, positionValueUsd: 9000 },
      ],
      { 1: 1, 2: 40, 3: 30 },
    );
    await assignTiersJob(deps);
    expect(write).toHaveBeenCalledWith(
      [
        { tokenId: 'big', tier: 1, reasons: ['position'], capacityLimited: false },
        { tokenId: 'small', tier: 2, reasons: ['position'], capacityLimited: true },
      ],
      NOW,
    );
  });
});
