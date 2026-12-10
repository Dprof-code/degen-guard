import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'How it works' };

export default function HowItWorksPage() {
  return (
    <>
      <PageHeader title="How it works" />
      <div className="max-w-prose">
        <ol className="mt-6 list-decimal space-y-4 pl-5">
          <li>
            <strong>Check a token.</strong> Paste its address. We read trading data from CoinGecko,
            the token’s settings from the Solana network and a price quote from Jupiter, then give
            three separate scores: Entry, Safety and Exitability.
          </li>
          <li>
            <strong>Watch it.</strong> Press Watch. We re-check it on a schedule. Tokens you watch
            or hold are checked more often. Every screen shows how old the data is.
          </li>
          <li>
            <strong>Get warned.</strong> If something gets worse, such as the pool shrinking or the
            token’s controls changing, you get an alert on the web and, if you linked it, in
            Telegram. Each alert shows the evidence behind it.
          </li>
          <li>
            <strong>Understand why.</strong> Plain-language explanations are written by an AI from
            the same numbers. The AI never sets a score or sends an alert.
          </li>
        </ol>
        <h2 className="mt-10 text-2xl font-bold">What DegenGuard never does</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li>It never trades, swaps or holds your money.</li>
          <li>It never asks for a seed phrase or private key.</li>
          <li>A wallet is optional and is only asked to sign a message to prove it is yours.</li>
          <li>It does not predict prices or tell you what to do.</li>
        </ul>
        <p className="mt-8">
          See the exact numbers on the{' '}
          <Link href="/methodology" className="text-accent underline">
            methodology page
          </Link>{' '}
          or look up a word in the{' '}
          <Link href="/glossary" className="text-accent underline">
            glossary
          </Link>
          .
        </p>
      </div>
    </>
  );
}
