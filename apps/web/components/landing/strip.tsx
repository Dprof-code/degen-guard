import { factorsFor, type ScoreKind } from '@/lib/score-explainer';

const KINDS: ScoreKind[] = ['entry', 'safety', 'exitability'];

/** Where the data comes from, then every factor the three scores read, in the app's own words. */
const SOURCES = ['CoinGecko onchain data', 'Solana RPC', 'Jupiter quotes'];

function items() {
  const factors = KINDS.flatMap((kind) => factorsFor(kind).map((f) => f.name));
  return [...SOURCES, ...Array.from(new Set(factors))];
}

export function Strip() {
  const list = items();
  return (
    <div className="rule-b relative flex items-stretch overflow-hidden">
      <p className="text-muted border-line bg-paper z-10 hidden shrink-0 items-center border-r px-6 text-sm sm:flex">
        What it reads
      </p>
      <div className="marquee-mask min-w-0 flex-1 overflow-hidden py-5" aria-hidden>
        <div className="marquee">
          {[0, 1].map((copy) => (
            <ul key={copy} className="flex shrink-0 items-center gap-10 pr-10">
              {list.map((name) => (
                <li key={name} className="flex items-center gap-10 whitespace-nowrap">
                  <span className="text-muted text-sm">{name}</span>
                  <span className="bg-line-strong size-1 rounded-full" />
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
      <ul className="sr-only">
        {list.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </div>
  );
}
