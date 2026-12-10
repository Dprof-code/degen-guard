import type { Metadata } from 'next';

import { SettingsView } from '@/components/auth/settings-view';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <div className="max-w-xl">
        <SettingsView />
      </div>
    </>
  );
}
