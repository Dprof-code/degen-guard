// Safety score: higher means fewer observed risk signals (SCORING §4.2).
import {
  acceleration,
  largestSellUsd,
  maxDrawdownPct,
  ratio,
  share,
  toNumber,
} from '@degenguard/indicators';
import type { KnownAuthority, Observed, TokenObservationSet } from '@degenguard/shared';
import type { ScoreResult } from '@degenguard/validation';

import { composeScore, subIndicator, usable, type SubIndicator } from './compose.js';
import { v1 } from './config/2026.12-v1.js';
import { holderShares } from './holders.js';
import { factor, mapped, ramped } from './inputs.js';

const HOUR_MS = 3_600_000;
const { S1, S2, S3, S4, S5 } = v1.safety;

export type SafetyOptions = {
  /** The mint is on the issuer allowlist, so its issuer controls score higher. */
  allowlisted: boolean;
};

const amount = (observed: Observed<string>) => toNumber(usable(observed));
const times100 = (value: number | null) => (value === null ? null : value * 100);

function authority(
  key: 'mintAuthority' | 'freezeAuthority',
  observed: Observed<KnownAuthority>,
  allowlisted: boolean,
): SubIndicator {
  const table = S1.inputs[key];
  const raw = usable(observed);
  const active = allowlisted ? table.allowlisted : table.active;
  const sub = raw === null ? null : raw === 'revoked' ? table.revoked : active;
  return subIndicator(key, table.weight, [observed], { raw, sub });
}

function honeypot(set: TokenObservationSet): SubIndicator {
  const table = S1.inputs.isHoneypot;
  const value = usable(set.isHoneypot);
  return subIndicator('isHoneypot', table.weight, [set.isHoneypot], {
    raw: value === null ? null : String(value),
    sub: value === null ? null : value ? table.honeypot : table.clean,
  });
}

/** The worst of the extensions present; plain SPL and metadata-only mints score full. */
function extensions(set: TokenObservationSet, allowlisted: boolean): SubIndicator {
  const table = S1.inputs.token2022Extensions;
  const controls = usable(set.token2022Extensions);
  const found: { name: string; score: number }[] = [];
  if (controls) {
    const bps = controls.transferFeeBps;
    if (bps !== null) {
      const [, score] = table.feeAbove.find(([limit]) => bps > limit) ?? [0, table.fee];
      found.push({ name: `transferFee ${String(bps)} bps`, score });
    }
    if (controls.transferHook) found.push({ name: 'transferHook', score: table.transferHook });
    if (controls.permanentDelegate) {
      found.push({
        name: 'permanentDelegate',
        score: allowlisted ? table.allowlistedDelegate : table.permanentDelegate,
      });
    }
  }
  return subIndicator('token2022Extensions', table.weight, [set.token2022Extensions], {
    raw: controls ? found.map((f) => f.name).join(', ') || 'none' : null,
    sub: controls ? Math.min(table.none, ...found.map((f) => f.score)) : null,
  });
}

/** Excluding pools when we have the list; otherwise CoinGecko's figure, as an estimate. */
function top10(set: TokenObservationSet): SubIndicator {
  const shares = holderShares(set);
  if (shares) return mapped('top10Share', S2.inputs.top10Share, [set.topHolders], shares.top10);
  const reported = toNumber(usable(set.holderDistribution)?.top_10 ?? null);
  const from: Observed<unknown> = { ...set.holderDistribution, status: 'estimated' };
  return mapped('top10Share', S2.inputs.top10Share, [from], reported);
}

function liquidityDrawdown(set: TokenObservationSet): number | null {
  const history = usable(set.liquiditySeries);
  const current = amount(set.liquidityUsd);
  if (!history || current === null) return null;
  const samples = [
    ...history.map((s) => ({ at: s.at, value: toNumber(s.liquidityUsd) })),
    { at: set.asOf, value: current },
  ];
  return maxDrawdownPct(samples, set.asOf, { windowMs: 6 * HOUR_MS, minSpanMs: HOUR_MS });
}

/** Sell share of the last hour minus that of the last day, in percentage points. */
function sellShareShift(set: TokenObservationSet): number | null {
  const hour = share(amount(set.sellVolumeUsd.h1), amount(set.buyVolumeUsd.h1));
  const day = share(amount(set.sellVolumeUsd.h24), amount(set.buyVolumeUsd.h24));
  return hour === null || day === null ? null : (hour - day) * 100;
}

function launchpad(set: TokenObservationSet): SubIndicator {
  const table = S5.inputs.launchpad;
  const launch = usable(set.launchpad);
  const state = () => {
    if (!launch) return null;
    if (!launch.isLaunchpad) return { raw: 'not a launchpad token', sub: table.done };
    if (launch.completed === null) return null;
    return launch.completed
      ? { raw: 'graduated', sub: table.done }
      : { raw: 'on the bonding curve', sub: table.onCurve };
  };
  return subIndicator('launchpad', table.weight, [set.launchpad], state() ?? noValue);
}

const noValue = { raw: null, sub: null };

function poolCount(set: TokenObservationSet): SubIndicator {
  const table = S5.inputs.poolCount;
  const count = usable(set.poolCount);
  const score = () => {
    if (count === null || count < 1) return null;
    if (count >= table.manyFrom) return table.many;
    return count === 1 ? table.one : table.few;
  };
  return subIndicator('poolCount', table.weight, [set.poolCount], { raw: count, sub: score() });
}

export function poolAgeHours(set: TokenObservationSet): number | null {
  const created = usable(set.poolCreatedAt);
  return created === null ? null : (Date.parse(set.asOf) - Date.parse(created)) / HOUR_MS;
}

export function scoreSafety(set: TokenObservationSet, options: SafetyOptions): ScoreResult {
  const { allowlisted } = options;
  const liquidity = amount(set.liquidityUsd);

  return composeScore(
    'safety',
    [
      factor('S1', S1, [
        authority('mintAuthority', set.mintAuthority, allowlisted),
        authority('freezeAuthority', set.freezeAuthority, allowlisted),
        honeypot(set),
        extensions(set, allowlisted),
      ]),
      factor('S2', S2, [
        top10(set),
        mapped(
          'largestHolderShare',
          S2.inputs.largestHolderShare,
          [set.topHolders],
          holderShares(set)?.largest ?? null,
        ),
        ramped('holderCount', S2.inputs.holderCount, [set.holderCount], usable(set.holderCount)),
      ]),
      factor('S3', S3, [
        ramped('liquidityUsd', S3.inputs.liquidityUsd, [set.liquidityUsd], liquidity),
        mapped(
          'liquidityDrawdown6h',
          S3.inputs.liquidityDrawdown6h,
          [set.liquidityUsd, set.liquiditySeries],
          liquidityDrawdown(set),
        ),
        mapped(
          'liquidityToFdv',
          S3.inputs.liquidityToFdv,
          [set.liquidityUsd, set.fdvUsd],
          times100(ratio(liquidity, amount(set.fdvUsd))),
        ),
        mapped(
          'lockedLiquidityPct',
          S3.inputs.lockedLiquidityPct,
          [set.lockedLiquidityPct],
          amount(set.lockedLiquidityPct),
        ),
      ]),
      factor('S4', S4, [
        mapped(
          'sellShareShift',
          S4.inputs.sellShareShift,
          [set.sellVolumeUsd.h1, set.buyVolumeUsd.h1, set.sellVolumeUsd.h24, set.buyVolumeUsd.h24],
          sellShareShift(set),
        ),
        mapped(
          'largestSellToLiquidity',
          S4.inputs.largestSellToLiquidity,
          [set.trades, set.liquidityUsd],
          times100(ratio(largestSellUsd(usable(set.trades)), liquidity)),
        ),
        mapped(
          'sellerSurge',
          S4.inputs.sellerSurge,
          [set.txns.h1, set.txns.h24],
          acceleration(usable(set.txns.h1)?.sellers ?? null, usable(set.txns.h24)?.sellers ?? null),
        ),
      ]),
      factor('S5', S5, [
        ramped('poolAgeHours', S5.inputs.poolAgeHours, [set.poolCreatedAt], poolAgeHours(set)),
        launchpad(set),
        poolCount(set),
      ]),
    ],
    { asOf: set.asOf },
  );
}
