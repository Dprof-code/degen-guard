'use client';

import Link from 'next/link';
import { Popover } from 'radix-ui';
import type { ReactNode } from 'react';

import { GLOSSARY, type TermId } from '@/lib/glossary';

/** Jargon with its meaning one tap away. Works with touch, mouse and keyboard. */
export function Term({ id, children }: { id: TermId; children?: ReactNode }) {
  const entry = GLOSSARY[id];
  return (
    <Popover.Root>
      <Popover.Trigger className="decoration-accent cursor-help underline decoration-dotted decoration-2 underline-offset-4">
        {children ?? entry.term}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          collisionPadding={12}
          className="border-line-strong bg-raised z-50 max-w-72 rounded-lg border p-3 text-sm shadow-lg"
        >
          <p>{entry.meaning}</p>
          <Link href={`/glossary#${id}`} className="text-accent mt-2 inline-block underline">
            Open the glossary
          </Link>
          <Popover.Arrow className="fill-line-strong" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
