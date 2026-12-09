import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS } from './settings.js';

describe('default settings', () => {
  it('matches the keys and defaults of TDD §4.2', () => {
    const defaults = Object.fromEntries(DEFAULT_SETTINGS.map((s) => [s.key, s.value]));

    expect(defaults).toEqual({
      'cg.daily_credit_budget': '15000',
      'cg.rate_limit_fraction': '0.8',
      'cg.websocket_enabled': 'false',
      'tiers.t1_cap': '10',
      'tiers.t2_cap': '30',
      'tiers.t3_cap': '30',
      'tiers.t1_pool_refresh_s': '30',
      'tiers.t2_pool_refresh_s': '120',
      'tiers.t3_pool_refresh_s': '600',
      'discovery.megafilter_interval_min': '10',
      'discovery.max_candidates_per_day': '200',
      'ai.enabled': 'true',
      'ai.user_requests_per_hour': '10',
      'ai.daily_token_budget': '2000000',
      'telegram.default_min_severity': 'high',
      'alerts.default_cooldown_min': '30',
      'guest.analyze_per_10min_per_ip': '5',
    });
  });
});
