import { scoreEntry, scoreSafety } from '@degenguard/scoring';
import type { TokenObservationSet } from '@degenguard/shared';
import type { ScoreResult } from '@degenguard/validation';

import { allowlistedIssuer } from './config/allowlist.js';
import { evaluateFlags, type Flag } from './flags.js';
import { applyOverrides } from './overrides.js';

export type Assessment = { entry: ScoreResult; safety: ScoreResult; flags: Flag[] };

/** Scores, flags and overrides together: no score leaves here without its risk caps. */
export function assessToken(set: TokenObservationSet): Assessment {
  const issuer = allowlistedIssuer(set.mint);
  const entry = scoreEntry(set);
  const safety = scoreSafety(set, { allowlisted: issuer !== null });
  const flags = evaluateFlags(set, { scores: [entry, safety], issuer });
  return { entry: applyOverrides(entry, flags), safety: applyOverrides(safety, flags), flags };
}
