import type { AuthorityStatus, DataSource } from '@degenguard/shared';

export type ResolvedAuthority = {
  status: AuthorityStatus;
  source: Extract<DataSource, 'solana_rpc' | 'coingecko'> | null;
  /** Both sources answered and differ (raises DATA_DISAGREEMENT). */
  disagreement: boolean;
};

const fromCoinGecko = (value: string | null): AuthorityStatus => {
  if (value === 'yes') return 'active';
  return value === 'no' ? 'revoked' : 'unknown';
};

/** The onchain value wins; CoinGecko fills in when the RPC could not answer. */
export function resolveAuthority(
  onchain: AuthorityStatus | null,
  coinGecko: string | null,
): ResolvedAuthority {
  const reported = fromCoinGecko(coinGecko);
  if (onchain !== null && onchain !== 'unknown') {
    return {
      status: onchain,
      source: 'solana_rpc',
      disagreement: reported !== 'unknown' && reported !== onchain,
    };
  }
  return {
    status: reported,
    source: reported === 'unknown' ? null : 'coingecko',
    disagreement: false,
  };
}
