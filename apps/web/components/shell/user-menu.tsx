'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DropdownMenu } from 'radix-ui';

import { ME_KEY } from '@/components/auth/use-me';
import { Icon } from '@/components/ui/icon';
import { signOut } from '@/lib/auth-api';
import { useTheme } from './theme-toggle';

const ITEM =
  'flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-3 text-sm outline-none data-[highlighted]:bg-brand/25';

/** Account name and the actions that belong to the person, not to a page. */
export function UserMenu({ name }: { name: string }) {
  const [theme, toggleTheme] = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const out = useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
      router.replace('/');
      router.refresh();
    },
  });

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label="Account menu"
        className="border-line-strong bg-raised hover:border-accent flex h-10 items-center gap-2 rounded-lg border pr-3 pl-1.5"
      >
        <span
          aria-hidden
          className="bg-brand grid size-7 place-items-center rounded-md text-sm font-bold text-white"
        >
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden max-w-28 truncate text-sm sm:inline">{name}</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className="border-line-strong bg-raised z-50 w-52 rounded-lg border p-1 shadow-xl"
        >
          <DropdownMenu.Item asChild>
            <Link href="/settings" className={ITEM}>
              <Icon name="settings" /> Settings
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild>
            <Link href="/wallet" className={ITEM}>
              <Icon name="wallet" /> Wallet
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item onSelect={toggleTheme} className={ITEM + ' sm:hidden'}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />{' '}
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="bg-line my-1 h-px" />
          <DropdownMenu.Item
            disabled={out.isPending}
            onSelect={() => {
              out.mutate();
            }}
            className={ITEM}
          >
            <Icon name="logout" /> Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
