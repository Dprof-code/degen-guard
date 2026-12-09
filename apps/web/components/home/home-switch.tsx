'use client';

import { useMe } from '@/components/auth/use-me';
import { Dashboard } from './dashboard';
import { GuestHome } from './guest-home';

/**
 * The root page has two faces. Guests, and anyone whose session is still being checked,
 * get the landing page (which is also what search engines see); signed-in people get
 * their overview.
 */
export function HomeSwitch() {
  const { data: me } = useMe();
  return me ? <Dashboard /> : <GuestHome />;
}
