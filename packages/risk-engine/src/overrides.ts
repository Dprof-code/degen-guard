// OV-1 to OV-5 (SCORING §5.2): critical risks cap scores, whatever the momentum.
import { capConfidence, labelFor, v1 } from '@degenguard/scoring';
import type { FlagCode, ScoreKind } from '@degenguard/shared';
import type { ScoreResult } from '@degenguard/validation';

import type { Flag } from './flags.js';

type Rule = {
  code: string;
  applies: (flag: Flag) => boolean;
  caps: Partial<Record<ScoreKind, number>>;
  /** Also sets a score that has no estimate. */
  setsMissing?: boolean;
  limitsConfidence?: boolean;
};

const any =
  (...codes: FlagCode[]) =>
  (flag: Flag) =>
    codes.includes(flag.code);

// In the order they are applied.
const RULES: Rule[] = [
  { code: 'OV-1', applies: (f) => f.severity === 'critical', caps: v1.caps.critical },
  {
    code: 'OV-2',
    applies: any('HONEYPOT', 'FREEZE_AUTHORITY_ACTIVE', 'PERMANENT_DELEGATE'),
    caps: v1.caps.cannotSell,
    setsMissing: true,
  },
  {
    code: 'OV-3',
    applies: any('LIQUIDITY_CRITICAL_LOW', 'LIQUIDITY_COLLAPSE'),
    caps: v1.caps.thinLiquidity,
  },
  {
    code: 'OV-4',
    applies: any('AUTHORITY_UNVERIFIED'),
    caps: v1.caps.authorityUnverified,
    limitsConfidence: true,
  },
  { code: 'OV-5', applies: (f) => f.severity === 'high', caps: v1.caps.high },
];

const BECAUSE: Partial<Record<FlagCode, string>> = {
  MINT_AUTHORITY_ACTIVE: 'the creator can still mint new tokens',
  FREEZE_AUTHORITY_ACTIVE: 'the creator can freeze token accounts',
  HONEYPOT: 'it is reported as a honeypot',
  PERMANENT_DELEGATE: 'a permanent delegate can move holders’ tokens',
  LIQUIDITY_CRITICAL_LOW: 'there is less than $5,000 of liquidity',
  LIQUIDITY_COLLAPSE: 'liquidity has collapsed within the last hour',
  DOMINANT_HOLDER: 'one holder owns half or more of the supply',
  HIGH_TRANSFER_FEE: 'transfers are charged more than 5 %',
  PRICE_COLLAPSE: 'the price fell by 70 % or more in 24 hours',
  AUTHORITY_UNVERIFIED: 'we could not check who controls the token',
};

const NAMES: Record<ScoreKind, string> = {
  entry: 'Entry',
  safety: 'Safety',
  exitability: 'Exitability',
};

/** Returns the score with every applicable cap, each one that lowered it listed. */
export function applyOverrides(result: ScoreResult, flags: Flag[]): ScoreResult {
  let score: ScoreResult = { ...result, flags: flags.map((f) => f.code) };

  for (const rule of RULES) {
    const cap = rule.caps[score.kind];
    const cause = flags.find(rule.applies);
    if (cap === undefined || !cause) continue;
    if (rule.limitsConfidence) score = capConfidence(score);

    const from = score.value;
    if (from === null ? !rule.setsMissing : from <= cap) continue;
    const verb = cap === 0 ? 'set to' : 'capped at';
    const reason = `${NAMES[score.kind]} ${verb} ${String(cap)} because ${BECAUSE[cause.code] ?? cause.message}.`;
    score = {
      ...score,
      value: cap,
      status: 'OK',
      label: labelFor(score.kind, cap),
      overrides: [...score.overrides, { code: rule.code, from, to: cap, reason }],
    };
  }
  return score;
}
