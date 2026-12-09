// The flag catalogue of SCORING §5.1, read from the same observations as the scores.
import { toNumber } from '@degenguard/indicators';
import { holderShares, poolAgeHours, usable, v1 } from '@degenguard/scoring';
import { FlagCode, type Severity, type TokenObservationSet } from '@degenguard/shared';
import type { ScoreResult } from '@degenguard/validation';

import type { AllowlistedIssuer } from './config/allowlist.js';

export type Flag = { code: FlagCode; severity: Severity; message: string };

export const FLAG_CATALOGUE: Record<FlagCode, { severity: Severity; message: string }> = {
  MINT_AUTHORITY_ACTIVE: {
    severity: 'critical',
    message: 'The creator can still mint new tokens, which would dilute holders.',
  },
  FREEZE_AUTHORITY_ACTIVE: {
    severity: 'critical',
    message: 'The creator can freeze token accounts, which would stop holders from selling.',
  },
  HONEYPOT: {
    severity: 'critical',
    message: 'CoinGecko reports this token as a honeypot: holders may be unable to sell it.',
  },
  PERMANENT_DELEGATE: {
    severity: 'critical',
    message: 'A permanent delegate can move or burn tokens in any wallet.',
  },
  LIQUIDITY_CRITICAL_LOW: {
    severity: 'critical',
    message: 'Less than $5,000 of liquidity: even small trades move the price a lot.',
  },
  LIQUIDITY_COLLAPSE: {
    severity: 'critical',
    message: 'Liquidity has fallen by half or more within the last hour.',
  },
  DOMINANT_HOLDER: { severity: 'critical', message: 'One holder owns half or more of the supply.' },
  HIGH_TRANSFER_FEE: {
    severity: 'high',
    message: 'Every transfer of this token is charged more than 5 %.',
  },
  PRICE_COLLAPSE: {
    severity: 'high',
    message: 'The price has fallen by 70 % or more over the last 24 hours.',
  },
  CONCENTRATED_HOLDERS: {
    severity: 'warning',
    message: 'The ten largest holders own more than 70 % of the supply.',
  },
  NEW_POOL: { severity: 'warning', message: 'The main trading pool is less than a day old.' },
  BONDING_CURVE: {
    severity: 'warning',
    message: 'The token is still on its launchpad curve and has not reached an open pool.',
  },
  LIQUIDITY_DROP: {
    severity: 'warning',
    message: 'Liquidity has fallen by a quarter or more within 15 minutes.',
  },
  ABNORMAL_SELLING: {
    severity: 'warning',
    message: 'Selling is unusually heavy compared with the past day.',
  },
  AUTHORITY_UNVERIFIED: {
    severity: 'warning',
    message: 'We could not check who can mint or freeze this token.',
  },
  ISSUER_CONTROLS: { severity: 'info', message: 'This issuer keeps control of the token.' },
  DATA_STALE: { severity: 'info', message: 'Some of the data behind these scores is out of date.' },
  DATA_DISAGREEMENT: {
    severity: 'info',
    message:
      'Two data sources disagree about who can mint or freeze this token. The onchain value is used.',
  },
};

type Liquidity = { at: number; value: number };

const liquidityHistory = (set: TokenObservationSet, windowMs: number): Liquidity[] => {
  const end = Date.parse(set.asOf);
  return (usable(set.liquiditySeries) ?? [])
    .flatMap((s) => {
      const value = toNumber(s.liquidityUsd);
      return value === null ? [] : [{ at: Date.parse(s.at), value }];
    })
    .filter((s) => s.at < end && s.at >= end - windowMs)
    .sort((a, b) => a.at - b.at);
};

const fallen = (value: number, peak: Liquidity[], dropPct: number) => {
  if (peak.length === 0) return false;
  const highest = Math.max(...peak.map((s) => s.value));
  return highest > 0 && value <= highest * (1 - dropPct / 100);
};

/** Down by half from the hour's earlier peak on this reading and on the one before it. */
function collapsed(set: TokenObservationSet, current: number | null): boolean {
  const { dropPct, windowMs } = v1.flags.liquidityCollapse;
  const history = liquidityHistory(set, windowMs);
  const previous = history.pop();
  if (current === null || !previous) return false;
  return fallen(current, history, dropPct) && fallen(previous.value, history, dropPct);
}

function dropped(set: TokenObservationSet, current: number | null): boolean {
  const { dropPct, windowMs } = v1.flags.liquidityDrop;
  return current !== null && fallen(current, liquidityHistory(set, windowMs), dropPct);
}

/** A factor counts as stale when half or more of the inputs it used are. */
const isStale = (result: ScoreResult) =>
  result.factors.some((factor) => {
    const used = factor.inputs.filter((input) => input.sub !== null);
    const stale = used.filter((input) => input.status === 'stale').length;
    return used.length > 0 && stale / used.length >= v1.flags.staleShare;
  });

export function evaluateFlags(
  set: TokenObservationSet,
  context: { scores: ScoreResult[]; issuer: AllowlistedIssuer | null },
): Flag[] {
  const { scores, issuer } = context;
  const limits = v1.flags;
  const mint = usable(set.mintAuthority);
  const freeze = usable(set.freezeAuthority);
  const controls = usable(set.token2022Extensions);
  const liquidity = toNumber(usable(set.liquidityUsd));
  const holders = holderShares(set);
  const age = poolAgeHours(set);
  const launch = usable(set.launchpad);
  const dayChange = usable(set.priceChange.h24);
  const selling = scores.find((s) => s.kind === 'safety')?.factors.find((f) => f.code === 'S4');
  const delegate = controls?.permanentDelegate === true;

  const present: Record<FlagCode, boolean> = {
    MINT_AUTHORITY_ACTIVE: !issuer && mint === 'active',
    FREEZE_AUTHORITY_ACTIVE: !issuer && freeze === 'active',
    HONEYPOT: usable(set.isHoneypot) === true,
    PERMANENT_DELEGATE: !issuer && delegate,
    LIQUIDITY_CRITICAL_LOW: liquidity !== null && liquidity < limits.liquidityCriticalUsd,
    LIQUIDITY_COLLAPSE: collapsed(set, liquidity),
    DOMINANT_HOLDER: holders !== null && holders.largest >= limits.dominantHolderPct,
    HIGH_TRANSFER_FEE: (controls?.transferFeeBps ?? 0) > limits.highTransferFeeBps,
    PRICE_COLLAPSE: dayChange !== null && dayChange <= -limits.priceCollapsePct,
    CONCENTRATED_HOLDERS: holders !== null && holders.top10 > limits.concentratedTop10Pct,
    NEW_POOL: age !== null && age < limits.newPoolHours,
    BONDING_CURVE: launch?.isLaunchpad === true && launch.completed === false,
    LIQUIDITY_DROP: dropped(set, liquidity),
    ABNORMAL_SELLING:
      typeof selling?.value === 'number' && selling.value < limits.abnormalSellingBelow,
    AUTHORITY_UNVERIFIED: mint === null || freeze === null,
    ISSUER_CONTROLS: issuer !== null && (mint === 'active' || freeze === 'active' || delegate),
    DATA_STALE: scores.some(isStale),
    DATA_DISAGREEMENT: set.disagreements.length > 0,
  };

  return FlagCode.filter((code) => present[code]).map((code) => ({
    code,
    ...FLAG_CATALOGUE[code],
    ...(code === 'ISSUER_CONTROLS' && issuer ? { message: issuer.reason } : {}),
  }));
}
