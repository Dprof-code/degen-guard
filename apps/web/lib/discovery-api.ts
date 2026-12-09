// Feed and screener calls to /api/v1/discovery/* (TDD §6.6). Filters travel as query text.
import { feedResponseSchema, type FeedTab, type FeedSort } from '@degenguard/validation';

import { call } from './http';

export type DiscoveryControls = {
  tab: FeedTab;
  sort: FeedSort;
  hideCritical: boolean;
  /** Text fields stay text until sent: an empty one means "no filter". */
  minLiquidityUsd: string;
  minVolume24hUsd: string;
  minEntry: string;
  minSafety: string;
  // Screener only.
  poolAgeMinH: string;
  poolAgeMaxH: string;
  maxLiqDrawdown6hPct: string;
  volumeTrend: '' | 'positive';
  launchpad: 'include' | 'exclude' | 'only';
};

export const DEFAULT_CONTROLS: DiscoveryControls = {
  tab: 'all',
  sort: 'entry',
  hideCritical: true,
  minLiquidityUsd: '',
  minVolume24hUsd: '',
  minEntry: '',
  minSafety: '',
  poolAgeMinH: '',
  poolAgeMaxH: '',
  maxLiqDrawdown6hPct: '',
  volumeTrend: '',
  launchpad: 'include',
};

const NUMERIC = [
  'minLiquidityUsd',
  'minVolume24hUsd',
  'minEntry',
  'minSafety',
  'poolAgeMinH',
  'poolAgeMaxH',
  'maxLiqDrawdown6hPct',
] as const;

/** The query string for the controls. Empty fields and untouched defaults are left out. */
export function buildQuery(
  controls: DiscoveryControls,
  kind: 'feed' | 'screener',
  cursor?: string,
): string {
  const params = new URLSearchParams();
  params.set('tab', controls.tab);
  params.set('sort', controls.sort);
  params.set('hideCritical', String(controls.hideCritical));
  const keys = kind === 'feed' ? NUMERIC.slice(0, 4) : NUMERIC;
  for (const key of keys) {
    const text = controls[key].trim();
    if (text !== '' && Number.isFinite(Number(text))) params.set(key, text);
  }
  if (kind === 'screener') {
    if (controls.volumeTrend) params.set('volumeTrend', controls.volumeTrend);
    if (controls.launchpad !== 'include') params.set('launchpad', controls.launchpad);
  }
  if (cursor) params.set('cursor', cursor);
  return params.toString();
}

export const getFeedPage = (
  kind: 'feed' | 'screener',
  controls: DiscoveryControls,
  cursor?: string,
) =>
  call(
    'GET',
    `/api/v1/discovery/${kind}?${buildQuery(controls, kind, cursor)}`,
    feedResponseSchema,
  );
