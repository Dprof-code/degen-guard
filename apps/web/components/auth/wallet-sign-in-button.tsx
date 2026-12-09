'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '@/lib/api';
import { getWalletChallenge, verifyWallet } from '@/lib/auth-api';
import { installedSolanaWallets, watchWallets, type SolanaWallet } from '@/lib/wallet';
import { Button } from '../ui/button';

type Props = { link?: boolean; onDone: (result?: { isNewUser: boolean }) => void };

export function WalletSignInButton({ link = false, onDone }: Props) {
  const [wallets, setWallets] = useState<SolanaWallet[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => {
      setWallets(installedSolanaWallets());
    };
    refresh();
    return watchWallets(refresh);
  }, []);

  async function signIn(wallet: SolanaWallet) {
    setBusy(wallet.name);
    setProblem(null);
    try {
      const account = await wallet.connect();
      const challenge = await getWalletChallenge(account.address);
      const signature = await wallet.signMessage(account, challenge.message);
      onDone(
        await verifyWallet(
          { publicKey: account.address, message: challenge.message, signature },
          link,
        ),
      );
    } catch (error) {
      setProblem(
        error instanceof ApiError
          ? error.message
          : 'The wallet did not sign the message. Nothing was sent; you can try again.',
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      <p>No transaction, no fees. We never ask for your seed phrase or private key.</p>
      {wallets.length === 0 ? (
        <p className="text-muted">
          No Solana wallet was found in this browser. Install one, or use email or Telegram.
        </p>
      ) : (
        <ul className="space-y-2">
          {wallets.map((wallet) => (
            <li key={wallet.name}>
              <Button
                variant="quiet"
                disabled={busy !== null}
                onClick={() => void signIn(wallet)}
                className="w-full justify-start gap-3"
              >
                {/* Wallet icons are data URIs supplied by the wallet. */}
                <img src={wallet.icon} alt="" width={24} height={24} />
                {busy === wallet.name
                  ? 'Waiting for your wallet…'
                  : `${link ? 'Link' : 'Sign in with'} ${wallet.name}`}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p role="alert" className="text-critical-fg font-semibold">
          {problem}
        </p>
      )}
    </div>
  );
}
