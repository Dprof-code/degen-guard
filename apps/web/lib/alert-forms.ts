// What the alert form offers for each type, and how its answers become the API's params.
import type { AlertType } from '@degenguard/shared';

import { formatUsd } from './format';

export type Field = {
  key: string;
  label: string;
  hint?: string;
  kind: 'usd' | 'number' | 'choice';
  choices?: { value: string; label: string }[];
  optional?: boolean;
  /** Extra conditions are tucked away until asked for. */
  advanced?: boolean;
  /** Inclusive limits for numbers. */
  min?: number;
  max?: number;
};

export type AlertKind = {
  type: AlertType;
  /** Short name for the picker. */
  label: string;
  /** What it does, in plain words. */
  description: string;
  fields: Field[];
};

const WINDOWS = [
  { value: 'm15', label: '15 minutes' },
  { value: 'h1', label: '1 hour' },
  { value: 'h6', label: '6 hours' },
  { value: 'h24', label: '24 hours' },
];

// Positions-based target and stop alerts, and the risk subscription that watching sets up,
// are not offered here.
export const ALERT_KINDS: AlertKind[] = [
  {
    type: 'PRICE_ABOVE',
    label: 'Price goes up to a level',
    description: 'Tells you once the price reaches the level you pick.',
    fields: [{ key: 'priceUsd', label: 'Price in USD', kind: 'usd' }],
  },
  {
    type: 'PRICE_BELOW',
    label: 'Price falls to a level',
    description: 'Tells you once the price drops to the level you pick.',
    fields: [{ key: 'priceUsd', label: 'Price in USD', kind: 'usd' }],
  },
  {
    type: 'PRICE_CHANGE',
    label: 'Price moves a lot',
    description: 'Tells you when the price moves by more than a percentage you choose.',
    fields: [
      {
        key: 'pct',
        label: 'Change in percent',
        hint: 'Use a minus sign for a fall, such as -15.',
        kind: 'number',
        min: -1000,
        max: 1000,
      },
      { key: 'window', label: 'Over the last', kind: 'choice', choices: WINDOWS },
    ],
  },
  {
    type: 'LIQUIDITY_BELOW',
    label: 'Liquidity gets low',
    description:
      'Liquidity is the money in the pool that people trade against. When it is low, selling moves the price more.',
    fields: [{ key: 'liquidityUsd', label: 'Liquidity below (USD)', kind: 'usd' }],
  },
  {
    type: 'LIQUIDITY_CHANGE',
    label: 'Liquidity falls quickly',
    description: 'Tells you when liquidity drops by more than a percentage you choose.',
    fields: [
      { key: 'fallPct', label: 'Fall in percent', kind: 'number', min: 1, max: 100 },
      {
        key: 'windowMinutes',
        label: 'Within',
        kind: 'choice',
        choices: [
          { value: '15', label: '15 minutes' },
          { value: '60', label: '1 hour' },
          { value: '360', label: '6 hours' },
        ],
      },
    ],
  },
  {
    type: 'VOLUME_ABOVE',
    label: 'Trading picks up',
    description: 'Tells you when more than an amount you choose has been traded.',
    fields: [
      { key: 'volumeUsd', label: 'Volume above (USD)', kind: 'usd' },
      {
        key: 'window',
        label: 'Over the last',
        kind: 'choice',
        choices: [
          { value: 'h1', label: '1 hour' },
          { value: 'h24', label: '24 hours' },
        ],
      },
    ],
  },
  {
    type: 'ENTRY_ZONE',
    label: 'Price enters a range',
    description:
      'Tells you when the price is inside a range you pick, and any extra conditions you add are met.',
    fields: [
      { key: 'low', label: 'Range starts at (USD)', kind: 'usd' },
      { key: 'high', label: 'Range ends at (USD)', kind: 'usd' },
      {
        key: 'minVolumeAccel',
        label: 'Trading at least this many times busier than usual',
        hint: 'For example 1.5.',
        kind: 'number',
        optional: true,
        advanced: true,
        min: 0.1,
        max: 1000,
      },
      {
        key: 'minLiquidityUsd',
        label: 'Liquidity at least (USD)',
        kind: 'usd',
        optional: true,
        advanced: true,
      },
      {
        key: 'minBuyShare',
        label: 'Buying at least this percent of recent trading',
        kind: 'number',
        optional: true,
        advanced: true,
        min: 0,
        max: 100,
      },
      {
        key: 'minSafety',
        label: 'Safety score at least',
        kind: 'number',
        optional: true,
        advanced: true,
        min: 0,
        max: 100,
      },
    ],
  },
  {
    type: 'SCORE_THRESHOLD',
    label: 'A score changes',
    description: 'Tells you when the Entry, Safety or Exit score crosses a value you pick.',
    fields: [
      {
        key: 'score',
        label: 'Score',
        kind: 'choice',
        choices: [
          { value: 'entry', label: 'Entry' },
          { value: 'safety', label: 'Safety' },
          { value: 'exitability', label: 'Exit' },
        ],
      },
      {
        key: 'direction',
        label: 'When it goes',
        kind: 'choice',
        choices: [
          { value: 'below', label: 'Down to' },
          { value: 'above', label: 'Up to' },
        ],
      },
      { key: 'value', label: 'Value (0 to 100)', kind: 'number', min: 0, max: 100 },
    ],
  },
  {
    type: 'THESIS_STATE',
    label: 'The setup weakens',
    description: 'Tells you when the setup for this token weakens or stops holding.',
    fields: [],
  },
];

export const kindOf = (type: AlertType) => ALERT_KINDS.find((kind) => kind.type === type);

/** What a person types into a money box: "$1,200.50" is accepted. */
const cleanUsd = (text: string) => text.trim().replace(/[$,\s]/g, '');

export type Values = Record<string, string>;
export type Built =
  { ok: true; params: Record<string, unknown> } | { ok: false; errors: Record<string, string> };

/** Checks the answers and builds the params the API expects. The API checks them again. */
export function buildParams(kind: AlertKind, values: Values): Built {
  const errors: Record<string, string> = {};
  const params: Record<string, unknown> = {};

  for (const field of kind.fields) {
    const raw = (values[field.key] ?? '').trim();
    if (raw === '') {
      if (!field.optional && field.kind !== 'choice') errors[field.key] = 'Fill this in.';
      if (field.kind === 'choice' && !field.optional) {
        const first = field.choices?.[0]?.value;
        if (first === undefined) errors[field.key] = 'Pick one.';
        else params[field.key] = field.key === 'windowMinutes' ? Number(first) : first;
      }
      continue;
    }
    if (field.kind === 'choice') {
      params[field.key] = field.key === 'windowMinutes' ? Number(raw) : raw;
    } else if (field.kind === 'usd') {
      const text = cleanUsd(raw);
      if (!/^\d+(\.\d+)?$/.test(text) || Number(text) <= 0) {
        errors[field.key] = 'Enter an amount above zero, such as 0.0123.';
      } else {
        params[field.key] = text;
      }
    } else {
      const number = Number(raw);
      const low = field.min ?? -Infinity;
      const high = field.max ?? Infinity;
      if (!Number.isFinite(number) || number < low || number > high) {
        errors[field.key] =
          `Enter a number from ${String(field.min ?? 'any')} to ${String(field.max ?? 'any')}.`;
      } else {
        params[field.key] = number;
      }
    }
  }

  if (kind.type === 'ENTRY_ZONE' && !errors['low'] && !errors['high']) {
    if (Number(params['low']) >= Number(params['high'])) {
      errors['high'] = 'The range must end above where it starts.';
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  // The form asks for a fall as a positive number and a share as a percent; the API wants
  // a negative change and a fraction.
  if (kind.type === 'LIQUIDITY_CHANGE') {
    params['pct'] = -Number(params['fallPct']);
    delete params['fallPct'];
  }
  if (typeof params['minBuyShare'] === 'number') params['minBuyShare'] /= 100;
  return { ok: true, params };
}

const WINDOW_WORDS: Record<string, string> = {
  m15: '15 minutes',
  h1: 'hour',
  h6: '6 hours',
  h24: '24 hours',
};
const SCORE_WORDS: Record<string, string> = {
  entry: 'Entry',
  safety: 'Safety',
  exitability: 'Exit',
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const amount = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? formatUsd(value) : '—';

/** One plain sentence for the alert list: what it waits for. */
export function describeAlert(type: AlertType, params: unknown): string {
  const p = (typeof params === 'object' && params !== null ? params : {}) as Record<
    string,
    unknown
  >;
  switch (type) {
    case 'PRICE_ABOVE':
      return `Price reaches ${amount(p['priceUsd'])} or more`;
    case 'PRICE_BELOW':
      return `Price falls to ${amount(p['priceUsd'])} or less`;
    case 'PRICE_CHANGE': {
      const pct = Number(p['pct']);
      const window = WINDOW_WORDS[text(p['window'])] ?? 'the chosen time';
      return `Price ${pct >= 0 ? 'rises' : 'falls'} ${String(Math.abs(pct))}% within the last ${window}`;
    }
    case 'LIQUIDITY_BELOW':
      return `Liquidity falls below ${amount(p['liquidityUsd'])}`;
    case 'LIQUIDITY_CHANGE':
      return `Liquidity falls ${String(Math.abs(Number(p['pct'])))}% within ${String(p['windowMinutes'])} minutes`;
    case 'VOLUME_ABOVE':
      return `More than ${amount(p['volumeUsd'])} traded in the last ${text(p['window']) === 'h1' ? 'hour' : '24 hours'}`;
    case 'ENTRY_ZONE':
      return `Price is between ${amount(p['low'])} and ${amount(p['high'])}`;
    case 'TARGET_HIT':
      return `Price reaches your target of ${amount(p['priceUsd'])}`;
    case 'STOP_HIT':
      return `Price falls to your stop of ${amount(p['priceUsd'])}`;
    case 'SCORE_THRESHOLD':
      return `${SCORE_WORDS[text(p['score'])] ?? 'A'} score goes ${text(p['direction']) === 'above' ? 'up to' : 'down to'} ${String(p['value'])}`;
    case 'SAFETY_RISK':
      return `New risks, from ${text(p['minSeverity']) === 'critical' ? 'critical' : 'high'} severity`;
    case 'THESIS_STATE':
      return 'The setup weakens or stops holding';
  }
}
