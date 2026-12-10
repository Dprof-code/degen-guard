import { isSolanaAddress } from '@degenguard/shared';
import type { Metadata } from 'next';

import { AskBox } from '@/components/ai/ask-box';
import { ERROR_COPY } from '@/lib/errors';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Ask about this token' };

export default async function AskPage({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  if (!isSolanaAddress(mint)) {
    return <p className="mt-8 text-lg font-semibold">{ERROR_COPY.ERR_INVALID_MINT}</p>;
  }
  return (
    <>
      <PageHeader
        title="Ask about this token"
        description={
          <>
            Answers come only from the data DegenGuard holds for this token. It will not say whether
            to buy or sell.
          </>
        }
      />
      <div className="max-w-2xl">
        <AskBox mint={mint} />
      </div>
    </>
  );
}
