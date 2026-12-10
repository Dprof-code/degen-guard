'use client';

import { useState } from 'react';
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
 * A token's picture when CoinGecko has one, over a mark made from the symbol and a colour
 * taken from the mint. The mark stays underneath, so it shows while the picture loads and
 * remains if the picture is missing or fails. It carries no market meaning.
 */
export function TokenAvatar({
  mint,
  symbol,
  imageUrl,
  className,
}: {
  mint: string;
  symbol: string | null;
  imageUrl?: string | null;
  className?: string;
}) {
  // Remember which address failed, so a new address for the same token gets a fresh try.
  const [failed, setFailed] = useState<string | null>(null);
  let seed = 0;
  for (let i = 0; i < mint.length; i += 1) seed += mint.charCodeAt(i);
  const letters = (symbol ?? mint)
    .replace(/[^\p{L}\p{N}]/gu, '')
    .slice(0, 2)
    .toUpperCase();
  const showImage = imageUrl && imageUrl.startsWith('https://') && failed !== imageUrl;
  return (
    <span
      aria-hidden
      className={cn(
        'relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full text-sm font-bold text-white',
        HUES[seed % HUES.length],
        className,
      )}
    >
      {letters || '?'}
      {showImage && (
        // A plain image: the address comes from CoinGecko's own image host, and sending it
        // through our server would add a proxy to run for a decoration.
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            setFailed(imageUrl);
          }}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  );
}
