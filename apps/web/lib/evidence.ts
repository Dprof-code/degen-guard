// Turns the saved evidence of an alert into rows and a before/after pair people can read.
import { formatUsd } from './format';

type Evidence = Record<string, unknown>;

const asRecord = (value: unknown): Evidence =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Evidence) : {};

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const LABELS: Record<string, string> = {
  value: 'Value',
  threshold: 'Your limit',
  before: 'Before',
  after: 'Now',
  ratio: 'Now as a share of before',
  window: 'Over',
  metric: 'Measured',
  sellShareH1: 'Share of trading that was selling (1 h)',
  sellerSurge: 'Sellers compared with usual',
  priceChangeH1Pct: 'Price change (1 h)',
  observedAt: 'Data from',
  beforeObservedAt: 'Earlier data from',
};

const METRIC_WORDS: Record<string, string> = {
  priceUsd: 'Price',
  liquidityUsd: 'Liquidity',
  sellShareH1: 'Selling share',
};

/** Whether the numbers are money, judged by the evidence's own metric. */
const isMoney = (evidence: Evidence) =>
  typeof evidence['metric'] === 'string' && evidence['metric'].endsWith('Usd');

function show(key: string, value: unknown, evidence: Evidence): string {
  if (typeof value === 'string') {
    if (key === 'metric') return METRIC_WORDS[value] ?? value;
    if (key === 'observedAt' || key.endsWith('ObservedAt')) {
      const time = new Date(value);
      return Number.isNaN(time.getTime()) ? value : time.toLocaleString();
    }
    return value;
  }
  if (!isNumber(value)) return '—';
  if (key === 'ratio') return `${(value * 100).toFixed(0)}%`;
  if (key === 'sellShareH1') return `${(value * 100).toFixed(0)}%`;
  if (key === 'priceChangeH1Pct') return `${value.toFixed(1)}%`;
  if (
    (key === 'before' || key === 'after' || key === 'value' || key === 'threshold') &&
    isMoney(evidence)
  ) {
    return formatUsd(value);
  }
  return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(4)));
}

export function evidenceRows(evidence: unknown): { label: string; value: string }[] {
  const record = asRecord(evidence);
  return Object.entries(record)
    .filter(([, value]) => value !== null && value !== undefined && typeof value !== 'object')
    .map(([key, value]) => ({
      label: LABELS[key] ?? key,
      value: show(key, value, record),
    }));
}

/** Two bars on one scale, only when the evidence holds a before and an after. */
export function evidenceShift(evidence: unknown) {
  const record = asRecord(evidence);
  const { before, after } = record;
  if (!isNumber(before) || !isNumber(after) || before < 0 || after < 0) return null;
  const top = Math.max(before, after);
  if (top === 0) return null;
  return {
    before: show('before', before, record),
    after: show('after', after, record),
    beforeWidth: Math.round((before / top) * 100),
    afterWidth: Math.round((after / top) * 100),
  };
}
