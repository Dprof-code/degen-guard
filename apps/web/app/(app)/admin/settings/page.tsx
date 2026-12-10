import type { Metadata } from 'next';

import { AdminOnly } from '@/components/admin/admin-only';
import { SettingsView } from '@/components/admin/settings-view';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'Operational settings' };

export default function AdminSettingsPage() {
  return (
    <>
      <PageHeader
        title="Operational settings"
        description={
          <>
            Every change needs a reason and is recorded with who made it. Refresh intervals apply
            within about a minute, with no restart. Scoring numbers are not settings.
          </>
        }
      />
      <div className="max-w-3xl">
        <AdminOnly>
          <SettingsView />
        </AdminOnly>
      </div>
    </>
  );
}
