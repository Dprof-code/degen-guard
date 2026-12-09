import Link from 'next/link';

export function DisclaimerFooter() {
  return (
    <footer className="border-line text-muted mt-16 border-t py-6 text-sm">
      <p>Scores describe current data. They are not predictions or financial advice.</p>
      <p>DegenGuard never trades for you and never asks for a seed phrase or private key.</p>
      <nav aria-label="About" className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <Link href="/how-it-works" className="underline">
          How it works
        </Link>
        <Link href="/methodology" className="underline">
          How scores are worked out
        </Link>
        <Link href="/glossary" className="underline">
          Glossary
        </Link>
        <Link href="/legal/terms" className="underline">
          Terms
        </Link>
        <Link href="/legal/privacy" className="underline">
          Privacy
        </Link>
        <Link href="/legal/disclaimer" className="underline">
          Disclaimer
        </Link>
      </nav>
    </footer>
  );
}
