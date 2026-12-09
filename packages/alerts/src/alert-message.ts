// Plain-language copy for the events of user alerts (MONITORING §10). No trade instructions.
import type { AlertType } from '@degenguard/shared';

import type { Evaluation } from './evaluate.js';
import type { RiskMessage } from './risk-message.js';

const num = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const price = (value: unknown) => {
  const n = num(value);
  if (n === null) return null;
  if (n >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  if (n <= 0) return '$0';
  // Small prices need their significant digits, written out without an exponent.
  const digits = Math.min(18, Math.max(2, 2 - Math.floor(Math.log10(n))));
  return `$${n.toFixed(digits).replace(/0+$/, '')}`;
};
const usd = (value: unknown) => {
  const n = num(value);
  return n === null ? null : `$${Math.round(n).toLocaleString('en-US')}`;
};
const pct = (value: unknown, digits = 0) => {
  const n = num(value);
  return n === null ? null : `${Math.abs(n).toFixed(digits)}%`;
};

const CHECK = 'Check the token page for the full picture.';
const REVIEW = 'Review your position and check the token page.';

type Parts = { title: string; summary: string; action: string };
type Template = (e: Record<string, unknown>, name: string) => Parts;

const TEMPLATES: Record<AlertType, Template> = {
  PRICE_ABOVE: (e, name) => ({
    title: `${name} reached ${price(e['threshold']) ?? 'your price'}`,
    summary: `The price is ${price(e['value']) ?? 'now'}, at or above the ${price(e['threshold']) ?? 'level'} you set.`,
    action: CHECK,
  }),
  PRICE_BELOW: (e, name) => ({
    title: `${name} fell to ${price(e['threshold']) ?? 'your price'}`,
    summary: `The price is ${price(e['value']) ?? 'now'}, at or below the ${price(e['threshold']) ?? 'level'} you set.`,
    action: CHECK,
  }),
  PRICE_CHANGE: (e, name) => {
    const up = (num(e['threshold']) ?? 0) > 0;
    return {
      title: `${name} ${up ? 'rose' : 'fell'} ${pct(e['threshold']) ?? 'past your limit'}`,
      summary: `The price moved ${up ? 'up' : 'down'} ${pct(e['value'], 1) ?? 'sharply'} over the chosen window.`,
      action: CHECK,
    };
  },
  LIQUIDITY_BELOW: (e, name) => ({
    title: `Liquidity on ${name} is below ${usd(e['threshold']) ?? 'your limit'}`,
    summary: `Liquidity is ${usd(e['value']) ?? 'low'}. Less liquidity means selling moves the price more.`,
    action: REVIEW,
  }),
  LIQUIDITY_CHANGE: (e, name) => ({
    title: `Liquidity on ${name} fell ${pct(e['value']) ?? 'sharply'}`,
    summary: `Liquidity fell ${pct(e['value']) ?? 'sharply'}${
      usd(e['before']) && usd(e['after'])
        ? ` (${usd(e['before']) ?? ''} to ${usd(e['after']) ?? ''})`
        : ''
    } over ${typeof e['window'] === 'string' ? e['window'] : 'your window'}. Less liquidity means selling moves the price more.`,
    action: REVIEW,
  }),
  VOLUME_ABOVE: (e, name) => ({
    title: `Trading volume on ${name} passed ${usd(e['threshold']) ?? 'your limit'}`,
    summary: `Volume is ${usd(e['value']) ?? 'high'} over the chosen window.`,
    action: CHECK,
  }),
  ENTRY_ZONE: (e, name) => ({
    title: `${name} is in your price zone`,
    summary: `The price is ${price(e['value']) ?? 'inside your zone'} and the conditions you chose are met.`,
    action: CHECK,
  }),
  TARGET_HIT: (e, name) => ({
    title: `${name} reached your target`,
    summary: `The price is ${price(e['value']) ?? 'now'}, at or above your target of ${price(e['threshold']) ?? 'the level you set'}.`,
    action: REVIEW,
  }),
  STOP_HIT: (e, name) => ({
    title: `${name} reached your stop level`,
    summary: `The price is ${price(e['value']) ?? 'now'}, at or below your stop of ${price(e['threshold']) ?? 'the level you set'}.`,
    action: REVIEW,
  }),
  SCORE_THRESHOLD: (e, name) => ({
    title: `A score for ${name} crossed ${String(num(e['threshold']) ?? 'your value')}`,
    summary: `The ${typeof e['metric'] === 'string' ? e['metric'].replace('Score', ' score') : 'score'} is ${String(num(e['value']) ?? '?')}, ${e['direction'] === 'above' ? 'at or above' : 'at or below'} the ${String(num(e['threshold']) ?? '?')} you set.`,
    action: CHECK,
  }),
  SAFETY_RISK: (_e, name) => ({
    title: `A risk warning for ${name}`,
    summary: 'DegenGuard found a new risk for this token.',
    action: REVIEW,
  }),
  THESIS_STATE: (e, name) => ({
    title: `The setup for ${name} changed`,
    summary: `The setup is now ${typeof e['value'] === 'string' ? e['value'].toLowerCase() : 'in a new state'}.`,
    action: CHECK,
  }),
};

export function alertMessage(
  type: AlertType,
  evaluation: Pick<Evaluation, 'evidence'>,
  symbol: string | null,
  isSimulated: boolean,
): RiskMessage {
  const name = symbol ? `$${symbol}` : 'this token';
  const { title, summary, action } = TEMPLATES[type](evaluation.evidence, name);
  const prefix = isSimulated ? '[SIMULATION] ' : '';
  const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  return {
    title: `${prefix}${cap(title)}`,
    plainSummary: `${prefix}${summary}`,
    suggestedAction: action,
  };
}
