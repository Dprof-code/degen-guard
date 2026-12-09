import { scoreEntry, scoreExitability, scoreSafety, type ExitDetails } from '@degenguard/scoring';
import { DEFAULT_POSITION_SIZE_USD, type TokenObservationSet } from '@degenguard/shared';
import type { ScoreResult } from '@degenguard/validation';

import { allowlistedIssuer } from './config/allowlist.js';
import { evaluateFlags, type Flag } from './flags.js';
import { applyOverrides } from './overrides.js';

export type Assessment = {
  entry: ScoreResult;
  safety: ScoreResult;
  exitability: ScoreResult;
  exit: ExitDetails | null;
  flags: Flag[];
};

/** Scores, flags and overrides together: no score leaves here without its risk caps. */
export function assessToken(
  set: TokenObservationSet,
  positionSizeUsd: string = DEFAULT_POSITION_SIZE_USD,
): Assessment {
  const issuer = allowlistedIssuer(set.mint);
  const entry = scoreEntry(set);
  const safety = scoreSafety(set, { allowlisted: issuer !== null });
  const { score: exitability, exit } = scoreExitability(set, positionSizeUsd);
  const flags = evaluateFlags(set, { scores: [entry, safety, exitability], issuer });
  return {
    entry: applyOverrides(entry, flags),
    safety: applyOverrides(safety, flags),
    exitability: applyOverrides(exitability, flags),
    exit,
    flags,
  };
}
