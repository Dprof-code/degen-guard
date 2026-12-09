// Turns analysis fields into words, so no internal names reach the screen.
import type { Severity, ThesisState } from '@degenguard/shared';
import type { AnalysisResponse } from '@degenguard/validation';

import { formatUsd } from './format';

const INPUT_LABELS: Record<string, string> = {
  priceUsd: 'Price',
  priceChange: 'Price changes',
  volumeUsd: 'Trading volume',
  buyVolumeUsd: 'Buying volume',
  sellVolumeUsd: 'Selling volume',
  txns: 'Trade counts',
  liquidityUsd: 'Liquidity',
  primaryPoolQuoteLiquidityUsd: 'Pool depth',
  liquiditySeries: 'Liquidity history (builds up as the token is checked again)',
  lockedLiquidityPct: 'Locked liquidity',
  fdvUsd: 'Fully diluted value',
  poolCreatedAt: 'Pool age',
  poolCount: 'Number of pools',
  candles5m: 'Price history',
  trades: 'Recent trades',
  mintAuthority: 'Who can create new tokens',
  freezeAuthority: 'Who can freeze tokens',
  isHoneypot: 'Honeypot check (whether holders are able to sell at all)',
  token2022Extensions: 'Extra token controls',
  holderCount: 'Number of holders',
  holderDistribution: 'Holder spread',
  topHolders: 'Largest holders',
  holderCountSeries: 'Holder growth',
  launchpad: 'Launchpad status',
  gtScore: 'GT Score',
  gtScoreDetails: 'GT Score details',
  exitQuote: 'Live selling quote',
  primaryPoolDexType: 'Pool type',
  primaryPoolFeePct: 'Pool fee',
};

/** Plain names for input keys such as "txns.h1", without repeats. */
export function inputNames(keys: string[]): string[] {
  const names = keys.map((key) => INPUT_LABELS[key.split('.')[0] ?? key] ?? 'Other data');
  return [...new Set(names)];
}

const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'warning', 'info'];

export const bySeverity = <T extends { severity: Severity }>(flags: T[]): T[] =>
  [...flags].sort(
    (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
  );

export const SETUP_TITLES: Record<ThesisState, string> = {
  ACTIVE: 'A setup is in place, not yet confirmed',
  CONFIRMED: 'The setup is confirmed by current data',
  WEAKENING: 'The setup is weakening',
  INVALIDATED: 'The setup no longer holds',
  EXPIRED: 'The setup has expired',
  BLOCKED: 'No setup: a critical risk blocks it',
  NO_SETUP: 'No setup right now',
};

/** SCORING §4.3 "maximum size under 3 % loss", said honestly. */
export function maxSizeSentence(exit: NonNullable<AnalysisResponse['exit']>): string | null {
  const max = exit.maxSizeForLossPct3;
  if (max === null) return null;
  if (Number(max) <= 0) return 'Even a small sale would lose more than 3% right now.';
  if (exit.method === 'amm_estimate') {
    return `Rough estimate: up to about ${formatUsd(max)} could be sold with under 3% loss.`;
  }
  // Quotes stop at $25,000, so that figure is a floor, not a ceiling.
  return Number(max) >= 25_000
    ? `You could likely sell ${formatUsd(max)} or more with under 3% loss right now.`
    : `You could likely sell about ${formatUsd(max)} with under 3% loss right now.`;
}
