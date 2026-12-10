import type { Metadata } from 'next';

import { WalletView } from '@/components/wallet/wallet-view';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Wallet' };

export default function WalletPage() {
  return (
    <>
      <PageHeader
        title="Wallet"
        description={
          <>
            Choose tokens from a wallet you own to keep under closer watch. Amounts are read from
            the Solana network when you open this page.
          </>
        }
      />
      <div className="max-w-2xl">
        <WalletView />
      </div>
    </>
  );
}
