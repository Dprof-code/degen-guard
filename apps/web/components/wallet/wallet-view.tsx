'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { WalletSignInButton } from '@/components/auth/wallet-sign-in-button';
import { useMe } from '@/components/auth/use-me';
import { Button } from '@/components/ui/button';
import { formatUsd, shortAddress } from '@/lib/format';
import {
  getHoldings,
  importHoldings,
  SKIP_WORDS,
  type Holding,
  type ImportHoldingsResponse,
} from '@/lib/wallet-holdings-api';

const MAX_IMPORT = 10;
const POSITIONS_KEY = ['positions'] as const;

export function NoKeysNotice() {
  return (
    <p className="cell border-line bg-surface/70 hover:border-line-strong rounded-xl border transition-colors duration-300 max-w-prose p-4">
      DegenGuard never asks for your seed phrase or a transaction. It only reads what a wallet
      holds, and only for wallets you proved are yours by signing a message. It cannot move
      anything.
    </p>
  );
}

export const holdingName = (h: Pick<Holding, 'symbol' | 'mint'>) =>
  h.symbol ? `$${h.symbol}` : shortAddress(h.mint);

export function HoldingsTable({
  holdings,
  selected,
  onToggle,
}: {
  holdings: Holding[];
  selected: ReadonlySet<string>;
  onToggle: (mint: string) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Tokens in this wallet</caption>
        <thead className="text-muted">
          <tr>
            <th scope="col" className="py-2 pr-3 font-medium">
              Track
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              Token
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              Amount
            </th>
            <th scope="col" className="py-2 font-medium">
              Value
            </th>
          </tr>
        </thead>
        <tbody>
          {holdings.map((h) => (
            <tr key={h.mint} className="border-line border-t">
              <td className="py-3 pr-3">
                {h.imported ? (
                  <span className="text-muted">Tracked</span>
                ) : (
                  <input
                    type="checkbox"
                    aria-label={`Track ${holdingName(h)}`}
                    checked={selected.has(h.mint)}
                    disabled={!selected.has(h.mint) && selected.size >= MAX_IMPORT}
                    onChange={() => {
                      onToggle(h.mint);
                    }}
                    className="size-5"
                  />
                )}
              </td>
              <td className="py-3 pr-3">{holdingName(h)}</td>
              <td className="py-3 pr-3 tabular-nums">{h.quantity}</td>
              <td className="py-3 tabular-nums">
                {h.priced ? formatUsd(h.valueUsd) : <span className="text-muted">Not priced</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ImportResult({ result }: { result: ImportHoldingsResponse }) {
  return (
    <div role="status" className="space-y-2">
      {result.positions.length > 0 && (
        <p className="font-semibold">
          Added {String(result.positions.length)}{' '}
          {result.positions.length === 1 ? 'position' : 'positions'}.{' '}
          <Link href="/positions" className="text-accent underline">
            See your positions
          </Link>
        </p>
      )}
      {result.positions.length > 0 && (
        <p className="text-muted">
          Entry price unknown: no profit or loss is shown until you add what you paid.
        </p>
      )}
      {result.skipped.length > 0 && (
        <ul className="list-disc pl-5">
          {result.skipped.map((s) => (
            <li key={s.mint}>
              {shortAddress(s.mint)}: {SKIP_WORDS[s.reason]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function WalletCard({
  wallet,
}: {
  wallet: { publicKey: string; unavailable: boolean; total: number; holdings: Holding[] };
}) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const add = useMutation({
    mutationFn: () => importHoldings(wallet.publicKey, [...selected]),
    onSuccess: async () => {
      setSelected(new Set());
      await queryClient.invalidateQueries({ queryKey: ['holdings'] });
      await queryClient.invalidateQueries({ queryKey: POSITIONS_KEY });
    },
  });
  const toggle = (mint: string) => {
    const next = new Set(selected);
    if (next.has(mint)) next.delete(mint);
    else next.add(mint);
    setSelected(next);
  };

  return (
    <section
      aria-label={`Wallet ${shortAddress(wallet.publicKey)}`}
      className="border-line space-y-3 rounded-xl border p-4"
    >
      <h2 className="font-display text-xl font-bold">Wallet {shortAddress(wallet.publicKey)}</h2>
      {wallet.unavailable ? (
        <p role="alert">We could not read this wallet just now. Try again shortly.</p>
      ) : wallet.holdings.length === 0 ? (
        <p className="text-muted">This wallet holds no tokens.</p>
      ) : (
        <>
          <HoldingsTable holdings={wallet.holdings} selected={selected} onToggle={toggle} />
          {wallet.total > wallet.holdings.length && (
            <p className="text-muted text-sm">
              Showing {String(wallet.holdings.length)} of {String(wallet.total)} tokens, the most
              valuable first.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              disabled={selected.size === 0 || add.isPending}
              onClick={() => {
                add.mutate();
              }}
            >
              {add.isPending ? 'Adding…' : `Track ${String(selected.size)} selected`}
            </Button>
            <span className="text-muted text-sm">Up to {String(MAX_IMPORT)} at a time.</span>
          </div>
        </>
      )}
      {add.isError && (
        <p role="alert" className="text-critical-fg">
          Could not add them. Try again.
        </p>
      )}
      {add.isSuccess && <ImportResult result={add.data} />}
    </section>
  );
}

export function WalletView() {
  const { data: me, isPending } = useMe();
  const router = useRouter();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!isPending && me === null) router.replace('/login?next=/wallet');
  }, [isPending, me, router]);
  const holdings = useQuery({ queryKey: ['holdings'], queryFn: getHoldings, enabled: !!me });

  if (isPending || me === null || holdings.isPending) {
    return <p className="text-muted mt-6">Loading your wallets…</p>;
  }
  if (holdings.isError) {
    return (
      <p role="alert" className="text-critical-fg mt-6">
        We could not load your wallets. Try again shortly.
      </p>
    );
  }
  return (
    <div className="mt-4 space-y-4">
      <NoKeysNotice />
      {holdings.data.length === 0 ? (
        <div className="space-y-3">
          <p>
            No wallet is linked yet. Sign a message with a wallet to prove it is yours. There is no
            transaction and no fee.
          </p>
          <WalletSignInButton
            link
            onDone={() => {
              void queryClient.invalidateQueries({ queryKey: ['holdings'] });
              void queryClient.invalidateQueries({ queryKey: ['me'] });
            }}
          />
        </div>
      ) : (
        holdings.data.map((wallet) => <WalletCard key={wallet.publicKey} wallet={wallet} />)
      )}
    </div>
  );
}
