import type { Metadata } from 'next';
import Link from 'next/link';

import { AdminOnly } from '@/components/admin/admin-only';
import { StatusView } from '@/components/admin/status-view';
import { PageHeader } from '@/components/ui/panel';

export const metadata: Metadata = { title: 'System status' };

export default function StatusPage() {
  return (
    <>
      <PageHeader title="System status" />
      <div className="max-w-3xl">
        <p className="mt-2">
          <Link href="/admin/settings" className="text-accent underline">
            Change operational settings
          </Link>
        </p>
        <AdminOnly>
          <StatusView />
        </AdminOnly>
      </div>
    </>
  );
}
