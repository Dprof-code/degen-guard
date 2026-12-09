import type { Metadata } from 'next';

import { WalletView } from '@/components/wallet/wallet-view';

export const metadata: Metadata = { title: 'Wallet' };

export default function WalletPage() {
  return (
    <div className="max-w-2xl py-6">
      <h1 className="font-display text-3xl font-bold">Wallet</h1>
      <p className="text-muted mt-1">
        Choose tokens from a wallet you own to keep under closer watch. Amounts are read from the
        Solana network when you open this page.
      </p>
      <WalletView />
    </div>
  );
}
