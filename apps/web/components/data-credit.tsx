import { COINGECKO_URL, GECKOTERMINAL_URL } from '@/lib/attribution';
import { cn } from '@/lib/cn';

const LINK = 'text-ink hover:text-accent font-medium underline underline-offset-2';

/**
 * The credit CoinGecko asks for wherever its data is shown. Put it beside the data, once per
 * view: market data is credited to the CoinGecko API, on-chain data to GeckoTerminal.
 */
export function DataCredit({ className }: { className?: string }) {
  return (
    <p className={cn('text-muted text-xs', className)}>
      Powered by{' '}
      <a href={COINGECKO_URL} target="_blank" rel="noopener" className={LINK}>
        CoinGecko API
      </a>
      . On-chain data provided by{' '}
      <a href={GECKOTERMINAL_URL} target="_blank" rel="noopener" className={LINK}>
        GeckoTerminal
      </a>
      .
    </p>
  );
}
