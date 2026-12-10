'use client';

import type { MeResponse } from '@degenguard/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ApiError } from '@/lib/api';
import { unlinkIdentity } from '@/lib/auth-api';
import { EmailCodeForm } from './email-code-form';
import { telegramConfigured, TelegramLoginWidget } from './telegram-login-widget';
import { ME_KEY } from './use-me';
import { WalletSignInButton } from './wallet-sign-in-button';
import { Button } from '../ui/button';

const NAMES = { email: 'Email', wallet: 'Wallet', telegram: 'Telegram' } as const;
type Provider = keyof typeof NAMES;

// Wallet addresses are long; an email or Telegram ID is shown whole.
const show = (provider: Provider, value: string) =>
  provider === 'wallet' ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;

export function ConnectionsPanel({ identities }: { identities: MeResponse['identities'] }) {
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState<Provider | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ME_KEY });

  const unlink = useMutation({
    mutationFn: unlinkIdentity,
    onSuccess: refresh,
  });
  const only = identities.length <= 1;
  const providers = (Object.keys(NAMES) as Provider[]).filter(
    (provider) => provider !== 'telegram' || telegramConfigured,
  );

  return (
    <section aria-labelledby="connections-title" className="space-y-4">
      <div>
        <h2 id="connections-title" className="font-display text-xl font-bold">
          Ways to sign in
        </h2>
        <p className="text-muted">Any of these opens the same account.</p>
      </div>
      <ul className="divide-line cell border-line bg-surface/70 hover:border-line-strong rounded-xl border transition-colors duration-300 divide-y">
        {identities.map((identity) => (
          <li key={identity.id} className="flex items-center justify-between gap-3 p-3">
            <span>
              <span className="font-semibold">{NAMES[identity.provider]}</span>
              <span className="text-muted block text-sm break-all">
                {show(identity.provider, identity.subject)}
              </span>
            </span>
            <Button
              variant="quiet"
              disabled={only || unlink.isPending}
              aria-label={`Remove ${NAMES[identity.provider]} ${show(identity.provider, identity.subject)}`}
              title={only ? 'Add another way to sign in first' : undefined}
              onClick={() => {
                unlink.mutate(identity.id);
              }}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      {unlink.error && (
        <p role="alert" className="text-critical-fg font-semibold">
          {unlink.error instanceof ApiError
            ? unlink.error.message
            : 'Could not remove it. Try again.'}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {providers.map((provider) => (
          <Button
            key={provider}
            variant="quiet"
            aria-pressed={adding === provider}
            onClick={() => {
              setAdding(adding === provider ? null : provider);
            }}
          >
            Add {NAMES[provider].toLowerCase()}
          </Button>
        ))}
      </div>
      {adding && (
        <div className="cell border-line bg-surface/70 hover:border-line-strong rounded-xl border transition-colors duration-300 p-4">
          {adding === 'email' && (
            <EmailCodeForm
              link
              onDone={() => {
                setAdding(null);
                void refresh();
              }}
            />
          )}
          {adding === 'wallet' && (
            <WalletSignInButton
              link
              onDone={() => {
                setAdding(null);
                void refresh();
              }}
            />
          )}
          {adding === 'telegram' && (
            <TelegramLoginWidget
              link
              onDone={() => {
                setAdding(null);
                void refresh();
              }}
            />
          )}
        </div>
      )}
    </section>
  );
}
