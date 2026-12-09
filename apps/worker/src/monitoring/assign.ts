import type { TokenWatchers, TierRow } from '@degenguard/database';
import type { Tier } from '@degenguard/shared';

import { assignTiers, type TierCandidate } from './tiers.js';

export type AssignDeps = {
  readWatchers: () => Promise<TokenWatchers[]>;
  /** Tokens whose discovery candidate is published (FR-DISC-03): tier 3. */
  readPublished: () => Promise<string[]>;
  readCaps: () => Promise<Record<Tier, number>>;
  write: (
    rows: TierRow[],
    now: Date,
  ) => Promise<{ added: number; changed: number; removed: number }>;
  now: () => Date;
};

/**
 * `assign-tiers`, every minute (MONITORING §4). Tokens in an open position are tier 1,
 * watched tokens and tokens with an active alert are tier 2 and published discovery tokens are
 * tier 3; a later task adds risk events.
 */
export async function assignTiersJob(deps: AssignDeps) {
  const watchers = await deps.readWatchers();
  const candidates = new Map<string, TierCandidate>(
    watchers.map((watcher) => [
      watcher.tokenId,
      {
        tokenId: watcher.tokenId,
        reasons: [...watcher.reasons],
        users: watcher.users,
        ...(watcher.positionValueUsd === undefined
          ? {}
          : { positionValueUsd: watcher.positionValueUsd }),
      },
    ]),
  );
  // A published token that someone also watches keeps its higher tier; the reason is added.
  for (const tokenId of await deps.readPublished()) {
    const existing = candidates.get(tokenId) ?? { tokenId, reasons: [], users: 0 };
    existing.reasons.push('discovery_published');
    candidates.set(tokenId, existing);
  }
  const assignments = assignTiers([...candidates.values()], await deps.readCaps());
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
