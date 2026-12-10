import { COINGECKO_URL, GECKOTERMINAL_URL } from '@/lib/attribution';
import { cn } from '@/lib/cn';

/** One partner logo, as supplied in the brand kit and unaltered, linked to its site. */
function Logo({
  href,
  name,
  file,
  width,
}: {
  href: string;
  name: string;
  file: string;
  width: number;
}) {
  return (
    <a href={href} target="_blank" rel="noopener" className="inline-flex items-center">
      {/* Plain images: the brand kit files are used exactly as supplied. */}
      <img
        src={`/brand/${file}-on-dark.svg`}
        alt={name}
        width={width}
        height={Math.round(width * 0.182)}
        className="on-dark h-auto"
      />
      <img
        src={`/brand/${file}-on-light.svg`}
        alt={name}
        width={width}
        height={Math.round(width * 0.182)}
        className="on-light h-auto"
      />
    </a>
  );
}

/**
 * The credit CoinGecko asks for wherever its data is shown, following brand.coingecko.com's
 * attribution guide: the logo, linked, with the "powered by" words beside it. Market data is
 * credited to the CoinGecko API and on-chain data to GeckoTerminal. Once per view.
 */
export function DataCredit({ className }: { className?: string }) {
  return (
    <p className={cn('text-muted flex flex-wrap items-center gap-x-2 gap-y-1 text-xs', className)}>
      <span>Data powered by</span>
      <Logo href={COINGECKO_URL} name="CoinGecko API" file="coingecko-api" width={130} />
      <span>On-chain data powered by</span>
      <Logo href={GECKOTERMINAL_URL} name="GeckoTerminal" file="geckoterminal" width={130} />
    </p>
  );
}
