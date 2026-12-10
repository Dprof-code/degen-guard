import Link from 'next/link';
import { useId } from 'react';

/** A shield holding three bars of different lengths: three scores, never one. */
export function BrandMark({ className = 'size-8' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gradient = `dg-g${uid}`;
  const cut = `dg-m${uid}`;
  return (
    <svg aria-hidden viewBox="0 0 64 64" className={className}>
      <defs>
        <linearGradient id={gradient} x1="8" y1="4" x2="58" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7b6cff" />
          <stop offset="1" stopColor="#2aa5ff" />
        </linearGradient>
        <mask id={cut}>
          <rect width="64" height="64" fill="#000" />
          <path d="M32 11 L47 16 V30 C47 40 40.5 47 32 53 C23.5 47 17 40 17 30 V16 Z" fill="#fff" />
          <rect x="22" y="26" width="5" height="15" rx="2.5" fill="#000" />
          <rect x="29.5" y="18" width="5" height="23" rx="2.5" fill="#000" />
          <rect x="37" y="30" width="5" height="11" rx="2.5" fill="#000" />
        </mask>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${gradient})`} />
      <rect width="64" height="64" fill="#fff" mask={`url(#${cut})`} />
    </svg>
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="inline-flex items-center gap-2.5" aria-label="DegenGuard home">
      <BrandMark />
      {!compact && (
        <span className="font-display text-lg font-bold tracking-tight">DegenGuard</span>
      )}
    </Link>
  );
}
