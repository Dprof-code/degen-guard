import Link from 'next/link';

/** The mark is a shield drawn as three stacked bars: three scores, never one. */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="inline-flex items-center gap-2.5" aria-label="DegenGuard home">
      <span
        aria-hidden
        className="from-brand grid size-8 place-items-center rounded-lg bg-gradient-to-br to-[#2aa5ff]"
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="white"
          strokeWidth="2.2"
          strokeLinecap="round"
        >
          <path d="M6 8h12M7.5 12h9M10 16h4" />
        </svg>
      </span>
      {!compact && (
        <span className="font-display text-lg font-bold tracking-tight">DegenGuard</span>
      )}
    </Link>
  );
}
