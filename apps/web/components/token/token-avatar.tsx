import { cn } from '@/lib/cn';

const HUES = [
  'bg-[#4338ca]',
  'bg-[#0e7490]',
  'bg-[#6d28d9]',
  'bg-[#047857]',
  'bg-[#a21caf]',
  'bg-[#1d4ed8]',
];

/**
 * Stand-in for a token logo: the API gives no icon URL, so this is a mark made from the
 * symbol and a colour taken from the mint. It carries no market meaning.
 */
export function TokenAvatar({
  mint,
  symbol,
  className,
}: {
  mint: string;
  symbol: string | null;
  className?: string;
}) {
  let seed = 0;
  for (let i = 0; i < mint.length; i += 1) seed += mint.charCodeAt(i);
  const letters = (symbol ?? mint)
    .replace(/[^\p{L}\p{N}]/gu, '')
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold text-white',
        HUES[seed % HUES.length],
        className,
      )}
    >
      {letters || '?'}
    </span>
  );
}
