import type { Tier } from '@degenguard/shared';

// MONITORING §4: the highest tier any reason gives a token.
export const REASON_TIER = {
  position: 1,
  risk_event: 1,
  scenario: 1,
  watchlist: 2,
  alert: 2,
  discovery_published: 3,
} as const satisfies Record<string, Tier>;
export type TierReason = keyof typeof REASON_TIER;

export type TierCandidate = {
  tokenId: string;
  reasons: TierReason[];
  /** Users affected: watchers, holders and alert owners. More users keep a token in the tier. */
  users: number;
  positionValueUsd?: number;
};

export type TierAssignment = {
  tokenId: string;
  tier: Tier;
  reasons: TierReason[];
  /** The token earned a higher tier than its cap allowed. */
  capacityLimited: boolean;
};

const earned = (reasons: readonly TierReason[]): Tier =>
  Math.min(...reasons.map((reason) => REASON_TIER[reason])) as Tier;

// Who stays when a tier is full: most users, then highest position value, then a stable order.
const byImportance = (a: TierCandidate, b: TierCandidate) =>
  b.users - a.users ||
  (b.positionValueUsd ?? 0) - (a.positionValueUsd ?? 0) ||
  a.tokenId.localeCompare(b.tokenId);

/**
 * Gives every candidate a tier. A token that does not fit its tier drops to the next one and
 * is marked `capacityLimited`; what does not fit tier 3 is not monitored.
 */
export function assignTiers(
  candidates: readonly TierCandidate[],
  caps: Record<Tier, number>,
): TierAssignment[] {
  const placed = new Map<string, TierAssignment>();
  let waiting: { candidate: TierCandidate; limited: boolean }[] = [];

  for (const tier of [1, 2, 3] as const) {
    const here = [
      ...waiting,
      ...candidates
        .filter((candidate) => candidate.reasons.length > 0 && earned(candidate.reasons) === tier)
        .map((candidate) => ({ candidate, limited: false })),
    ].sort((a, b) => byImportance(a.candidate, b.candidate));

    here.slice(0, Math.max(0, caps[tier])).forEach(({ candidate, limited }) => {
      placed.set(candidate.tokenId, {
        tokenId: candidate.tokenId,
        tier,
        reasons: candidate.reasons,
        capacityLimited: limited,
      });
    });
    waiting = here
      .slice(Math.max(0, caps[tier]))
      .map(({ candidate }) => ({ candidate, limited: true }));
  }
  return [...placed.values()].sort((a, b) => a.tier - b.tier || a.tokenId.localeCompare(b.tokenId));
}
