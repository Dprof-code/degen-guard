import type { TokenWatchers, TierRow } from '@degenguard/database';
import type { Tier } from '@degenguard/shared';

import { assignTiers, type TierCandidate } from './tiers.js';

export type AssignDeps = {
  readWatchers: () => Promise<TokenWatchers[]>;
  readCaps: () => Promise<Record<Tier, number>>;
  write: (
    rows: TierRow[],
    now: Date,
  ) => Promise<{ added: number; changed: number; removed: number }>;
  now: () => Date;
};

/**
 * `assign-tiers`, every minute (MONITORING §4). Watched tokens and tokens with an active
 * alert are tier 2; later tasks add positions, risk events and published discovery tokens.
 */
export async function assignTiersJob(deps: AssignDeps) {
  const watchers = await deps.readWatchers();
  const candidates: TierCandidate[] = watchers.map((watcher) => ({
    tokenId: watcher.tokenId,
    reasons: watcher.reasons,
    users: watcher.users,
  }));
  const assignments = assignTiers(candidates, await deps.readCaps());
  const changes = await deps.write(
    assignments.map(({ tokenId, tier, reasons, capacityLimited }) => ({
      tokenId,
      tier,
      reasons,
      capacityLimited,
    })),
    deps.now(),
  );
  return { monitored: assignments.length, ...changes };
}
