import type { Metadata } from 'next';

import { AdminOnly } from '@/components/admin/admin-only';
import { SettingsView } from '@/components/admin/settings-view';

export const metadata: Metadata = { title: 'Operational settings' };

export default function AdminSettingsPage() {
  return (
    <div className="max-w-3xl py-6">
      <h1 className="font-display text-3xl font-bold">Operational settings</h1>
      <p className="text-muted mt-2">
        Every change needs a reason and is recorded with who made it. Refresh intervals apply within
        about a minute, with no restart. Scoring numbers are not settings.
      </p>
      <AdminOnly>
        <SettingsView />
      </AdminOnly>
    </div>
  );
}
