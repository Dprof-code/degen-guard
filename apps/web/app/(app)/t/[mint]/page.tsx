import { isSolanaAddress } from '@degenguard/shared';
import type { Metadata } from 'next';

import { PasteAddressBox } from '@/components/paste-address-box';
import { TokenAnalysis } from '@/components/token/token-analysis';
import { ERROR_COPY } from '@/lib/errors';

export const metadata: Metadata = { title: 'Token check' };

export default async function TokenPage({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  if (!isSolanaAddress(mint)) {
    return (
      <>
        <p className="mt-8 text-lg font-semibold">{ERROR_COPY.ERR_INVALID_MINT}</p>
        <PasteAddressBox />
      </>
    );
  }
  return <TokenAnalysis key={mint} mint={mint} />;
}
