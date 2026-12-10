import Link from 'next/link';

import { DataCredit } from '@/components/data-credit';

const LINKS = [
  { href: '/how-it-works', label: 'How it works' },
  { href: '/methodology', label: 'How scores are worked out' },
  { href: '/glossary', label: 'Glossary' },
  { href: '/legal/terms', label: 'Terms' },
  { href: '/legal/privacy', label: 'Privacy' },
  { href: '/legal/disclaimer', label: 'Disclaimer' },
];

export function DisclaimerFooter({ signedIn = false }: { signedIn?: boolean }) {
  return (
    <footer
      className={
        signedIn
          ? 'frame page-x border-line text-muted w-full border-t py-6 pb-24 text-sm lg:pb-6'
          : 'frame page-x border-line text-muted w-full border-t py-8 text-sm'
      }
    >
      <p>Scores describe current data. They are not predictions or financial advice.</p>
      <p>DegenGuard never trades for you and never asks for a seed phrase or private key.</p>
      <DataCredit className="mt-2" />
      <nav aria-label="About" className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
        {LINKS.map((link) => (
          <Link key={link.href} href={link.href} className="hover:text-ink underline">
            {link.label}
          </Link>
        ))}
      </nav>
    </footer>
  );
}
