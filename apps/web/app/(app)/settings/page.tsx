import type { Metadata } from 'next';

import { SettingsView } from '@/components/auth/settings-view';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage() {
  return (
    <div className="max-w-xl py-6">
      <h1 className="font-display text-3xl font-bold">Settings</h1>
      <SettingsView />
    </div>
  );
}
