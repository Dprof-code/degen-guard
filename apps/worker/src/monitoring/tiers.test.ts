import { describe, expect, it } from 'vitest';

import { assignTiers, type TierCandidate } from './tiers.js';

const caps = { 1: 2, 2: 3, 3: 2 } as const;
const token = (
  tokenId: string,
  reasons: TierCandidate['reasons'],
  users = 1,
  positionValueUsd?: number,
): TierCandidate => ({
  tokenId,
  reasons,
  users,
  ...(positionValueUsd ? { positionValueUsd } : {}),
});

const tierOf = (result: ReturnType<typeof assignTiers>, id: string) =>
  result.find((r) => r.tokenId === id);

describe('assignTiers', () => {
  it('puts a watched token in tier 2', () => {
    const result = assignTiers([token('a', ['watchlist'])], caps);
    expect(result).toEqual([
      { tokenId: 'a', tier: 2, reasons: ['watchlist'], capacityLimited: false },
    ]);
  });

  it('takes the highest tier any reason gives', () => {
    const result = assignTiers([token('a', ['watchlist', 'position', 'alert'])], caps);
    expect(tierOf(result, 'a')?.tier).toBe(1);
  });

  it('puts published discovery tokens in tier 3 and ignores tokens with no reason', () => {
    const result = assignTiers([token('a', ['discovery_published']), token('b', [])], caps);
    expect(tierOf(result, 'a')?.tier).toBe(3);
    expect(tierOf(result, 'b')).toBeUndefined();
  });

  it('keeps the tokens with most users in a full tier 1 and demotes the rest to tier 2', () => {
    const result = assignTiers(
      [token('a', ['position'], 1), token('b', ['position'], 5), token('c', ['position'], 3)],
      caps,
    );
    expect(result.filter((r) => r.tier === 1).map((r) => r.tokenId)).toEqual(['b', 'c']);
    expect(tierOf(result, 'a')).toMatchObject({ tier: 2, capacityLimited: true });
  });

  it('breaks a tie by position value, then by id', () => {
    const result = assignTiers(
      [
        token('a', ['position'], 1, 100),
        token('b', ['position'], 1, 900),
        token('c', ['position'], 1, 900),
      ],
      caps,
    );
    expect(result.filter((r) => r.tier === 1).map((r) => r.tokenId)).toEqual(['b', 'c']);
  });

  it('cascades overflow downwards and drops what fits nowhere', () => {
    const many = Array.from({ length: 9 }, (_, i) => token(`t${String(i)}`, ['position'], 10 - i));
    const result = assignTiers(many, caps); // 2 + 3 + 2 = 7 places
    expect(result).toHaveLength(7);
    expect(result.filter((r) => r.tier === 1)).toHaveLength(2);
    expect(result.filter((r) => r.tier === 2)).toHaveLength(3);
    expect(result.filter((r) => r.tier === 3)).toHaveLength(2);
    expect(result.every((r) => r.tier === 1 || r.capacityLimited)).toBe(true);
    expect(tierOf(result, 't8')).toBeUndefined();
  });

  it('does not depend on input order', () => {
    const input = [
      token('a', ['watchlist'], 2),
      token('b', ['watchlist'], 2),
      token('c', ['position']),
    ];
    expect(assignTiers(input, caps)).toEqual(assignTiers([...input].reverse(), caps));
  });

  it('gives a tier with no room nothing', () => {
    expect(assignTiers([token('a', ['position'])], { 1: 0, 2: 0, 3: 0 })).toEqual([]);
  });
});
