import {
  scoreEntry,
  scoreExitability,
  scoreSafety,
  summarize,
  type ExitDetails,
} from '@degenguard/scoring';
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
  /** One or two plain sentences about the token as a whole. */
  summary: string;
};

/** Caps the score, then describes the capped result. */
const finish = (score: ScoreResult, flags: Flag[]): ScoreResult => {
  const capped = applyOverrides(score, flags);
  return { ...capped, summary: summarize(capped) };
};

/** The gravest warning if there is one, otherwise the Safety sentence; then the setup. */
function overall(entry: ScoreResult, safety: ScoreResult, flags: Flag[]): string {
  const grave =
    flags.find((f) => f.severity === 'critical') ?? flags.find((f) => f.severity === 'high');
  const first = grave?.message ?? safety.summary ?? '';
  return `${first} Entry setup: ${entry.label}.`;
}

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
  const scores = {
    entry: finish(entry, flags),
    safety: finish(safety, flags),
    exitability: finish(exitability, flags),
  };
  return { ...scores, exit, flags, summary: overall(scores.entry, scores.safety, flags) };
}
