// Wallet sign-in through the Wallet Standard. The wallet is asked to sign a plain text
// message only; no transaction is ever built or requested (CLAUDE.md §3 rule 1).
import { encodeBase58 } from '@degenguard/shared';
import { getWallets } from '@wallet-standard/app';

type Account = { address: string };
type Feature<T> = { readonly [key: string]: unknown } & T;

type ConnectFeature = { connect: () => Promise<{ accounts: readonly Account[] }> };
type SignMessageFeature = {
  signMessage: (input: {
    account: Account;
    message: Uint8Array;
  }) => Promise<readonly { signedMessage: Uint8Array; signature: Uint8Array }[]>;
};

export type SolanaWallet = {
  name: string;
  icon: string;
  connect: () => Promise<Account>;
  signMessage: (account: Account, message: string) => Promise<string>;
};

function feature<T>(features: Record<string, unknown>, name: string): Feature<T> | null {
  const found = features[name];
  return typeof found === 'object' && found !== null ? (found as Feature<T>) : null;
}

/** Wallets installed in this browser that can sign a message on Solana. */
export function installedSolanaWallets(): SolanaWallet[] {
  const wallets: SolanaWallet[] = [];
  for (const wallet of getWallets().get()) {
    const connect = feature<ConnectFeature>(wallet.features, 'standard:connect');
    const signer = feature<SignMessageFeature>(wallet.features, 'solana:signMessage');
    if (!connect || !signer) continue;
    wallets.push({
      name: wallet.name,
      icon: wallet.icon,
      async connect() {
        const { accounts } = await connect.connect();
        const [first] = accounts;
        if (!first) throw new Error('No account was shared');
        return first;
      },
      async signMessage(account, message) {
        const [result] = await signer.signMessage({
          account,
          message: new TextEncoder().encode(message),
        });
        if (!result) throw new Error('No signature came back');
        return encodeBase58(result.signature);
      },
    });
  }
  return wallets;
}

/** Calls `onChange` when a wallet is added or removed; returns the way to stop. */
export function watchWallets(onChange: () => void): () => void {
  const api = getWallets();
  const offRegister = api.on('register', onChange);
  const offUnregister = api.on('unregister', onChange);
  return () => {
    offRegister();
    offUnregister();
  };
}
