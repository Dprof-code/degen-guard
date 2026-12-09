import type { Metadata } from 'next';
import Link from 'next/link';

import { AdminOnly } from '@/components/admin/admin-only';
import { StatusView } from '@/components/admin/status-view';

export const metadata: Metadata = { title: 'System status' };

export default function StatusPage() {
  return (
    <div className="max-w-3xl py-6">
      <h1 className="font-display text-3xl font-bold">System status</h1>
      <p className="mt-2">
        <Link href="/admin/settings" className="text-accent underline">
          Change operational settings
        </Link>
      </p>
      <AdminOnly>
        <StatusView />
      </AdminOnly>
    </div>
  );
}
