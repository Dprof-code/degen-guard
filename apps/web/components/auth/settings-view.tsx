'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { ConnectionsPanel } from './connections-panel';
import { PreferencesForm } from './preferences-form';
import { TelegramAlertsPanel } from './telegram-alerts-panel';
import { useMe } from './use-me';

export function SettingsView() {
  const { data: me, isPending, isError } = useMe();
  const router = useRouter();

  // The cookie was missing, expired or revoked when the page opened. Signing out from here
  // goes home instead, so only the first answer decides.
  const decided = useRef(false);
  useEffect(() => {
    if (isPending || isError || decided.current) return;
    decided.current = true;
    if (me === null) router.replace('/login?next=/settings');
  }, [isPending, isError, me, router]);

  if (isPending || me === null) return <p className="text-muted mt-6">Loading your settings…</p>;
  if (isError) {
    return (
      <p role="alert" className="text-critical-fg mt-6 font-semibold">
        We could not load your settings. Refresh to try again.
      </p>
    );
  }
  return (
    <div className="mt-6 space-y-10">
      <ConnectionsPanel identities={me.identities} />
      <TelegramAlertsPanel telegram={me.telegram} />
      <PreferencesForm settings={me.settings} />
    </div>
  );
}
