// Plain-language copy for risk events (MONITORING §10, §11.3). No trade instructions.
import type { RiskRuleCode } from '@degenguard/shared';

export type RiskMessage = { title: string; plainSummary: string; suggestedAction: string };

type Evidence = Record<string, unknown>;

const num = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const usd = (value: unknown) => {
  const n = num(value);
  return n === null ? null : `$${Math.round(n).toLocaleString('en-US')}`;
};
const pct = (value: unknown, digits = 0) => {
  const n = num(value);
  return n === null ? null : `${Math.abs(n).toFixed(digits)}%`;
};

const REVIEW = 'Review your position and check the token page before adding more.';
const CHECK = 'Check the token page before adding more.';

type Template = (e: Evidence, name: string) => { title: string; summary: string; action: string };

const TEMPLATES: Record<RiskRuleCode, Template> = {
  R_LIQ_DROP_FAST: (e, name) => {
    const fall = num(e['ratio']) === null ? null : pct((1 - (num(e['ratio']) ?? 1)) * 100);
    const from = usd(e['before']);
    const to = usd(e['after']);
    return {
      title: `Liquidity on ${name} fell quickly`,
      summary:
        `Liquidity fell ${fall ?? 'sharply'} in 15 minutes${from && to ? ` (${from} to ${to})` : ''}. ` +
        'Less liquidity means selling moves the price more.',
      action: REVIEW,
    };
  },
  R_LIQ_DROP_SLOW: (e, name) => ({
    title: `Liquidity on ${name} has been falling`,
    summary: `Liquidity is ${pct((1 - (num(e['ratio']) ?? 1)) * 100) ?? 'much'} below its six-hour high${
      usd(e['after']) ? `, now ${usd(e['after']) ?? ''}` : ''
    }. Less liquidity means selling moves the price more.`,
    action: REVIEW,
  }),
  R_LIQ_FLOOR: (e, name) => ({
    title: `${name} has very little liquidity`,
    summary: `Liquidity is ${usd(e['after']) ?? 'under $5,000'}, below the $5,000 floor. Even small trades can move the price a lot.`,
    action: REVIEW,
  }),
  R_SELL_PRESSURE: (e, name) => ({
    title: `Heavy selling on ${name}`,
    summary: `${pct(num(e['after']) === null ? null : (num(e['after']) ?? 0) * 100) ?? 'Most'} of the last hour's trading volume was selling, more wallets are selling than usual, and the price is down ${pct(e['priceChangeH1Pct']) ?? 'sharply'}.`,
    action: REVIEW,
  }),
  R_PRICE_CRASH: (e, name) => ({
    title: `${name} dropped sharply`,
    summary: `The price fell ${pct(e['after']) ?? 'sharply'} in 15 minutes while the token kept trading.`,
    action: REVIEW,
  }),
  R_LARGE_HOLDER_EXIT: (e, name) => {
    const holders = Array.isArray(e['holders']) ? e['holders'].length : 0;
    return {
      title: `A large holder of ${name} reduced its stake`,
      summary: `${String(holders || 1)} of the biggest holders cut their balance by half or more since the last check. Large holders leaving can add selling pressure.`,
      action: REVIEW,
    };
  },
  R_LARGE_SELL: (e, name) => ({
    title: `A large sale of ${name}`,
    summary: `One sale of ${usd(e['after']) ?? 'a large amount'} was at least 5% of the pool's liquidity.`,
    action: CHECK,
  }),
  R_AUTHORITY_CHANGE: (e, name) => {
    const changes = Array.isArray(e['changes'])
      ? e['changes'].filter((c) => typeof c === 'string')
      : [];
    return {
      title: `${name} gained new creator controls`,
      summary: `A control that had been removed is active again${changes.length ? ` (${changes.join(', ')})` : ''}. The creator may be able to change the token in ways that affect holders.`,
      action: REVIEW,
    };
  },
  R_NEW_CRITICAL_FLAG: (e, name) => {
    const added = Array.isArray(e['added']) ? e['added'].filter((c) => typeof c === 'string') : [];
    return {
      title: `New critical warning on ${name}`,
      summary: `DegenGuard raised a new critical warning${added.length ? `: ${added.join(', ')}` : ''}. Open the analysis for the details.`,
      action: REVIEW,
    };
  },
  R_SAFETY_DROP: (e, name) => ({
    title: `The Safety score of ${name} fell`,
    summary: `The Safety score fell from ${String(num(e['before']) ?? '?')} to ${String(num(e['after']) ?? '?')} within an hour.`,
    action: CHECK,
  }),
  R_DATA_STALE: (_e, name) => ({
    title: `Data for ${name} is out of date`,
    summary:
      'DegenGuard has not received fresh pool data for this token for over five minutes, so its scores may be behind.',
    action: 'Wait for the next refresh before relying on the scores.',
  }),
};

/** The words in front of the title and summary: simulated events say so. */
export function riskMessage(
  rule: RiskRuleCode,
  evidence: Evidence,
  symbol: string | null,
  isSimulated: boolean,
): RiskMessage {
  const name = symbol ? `$${symbol}` : 'this token';
  const { title, summary, action } = TEMPLATES[rule](evidence, name);
  const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const prefix = isSimulated ? '[SIMULATION] ' : '';
  return {
    title: `${prefix}${cap(title)}`,
    plainSummary: `${prefix}${summary}`,
    suggestedAction: action,
  };
}
