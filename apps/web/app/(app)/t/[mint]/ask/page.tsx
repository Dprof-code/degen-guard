import { isSolanaAddress } from '@degenguard/shared';
import type { Metadata } from 'next';

import { AskBox } from '@/components/ai/ask-box';
import { ERROR_COPY } from '@/lib/errors';

export const metadata: Metadata = { title: 'Ask about this token' };

export default async function AskPage({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  if (!isSolanaAddress(mint)) {
    return <p className="mt-8 text-lg font-semibold">{ERROR_COPY.ERR_INVALID_MINT}</p>;
  }
  return (
    <div className="max-w-2xl py-6">
      <h1 className="font-display text-3xl font-bold">Ask about this token</h1>
      <p className="text-muted mt-1">
        Answers come only from the data DegenGuard holds for this token. It will not say whether to
        buy or sell.
      </p>
      <AskBox mint={mint} />
    </div>
  );
}
