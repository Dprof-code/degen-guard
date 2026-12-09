'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type SyntheticEvent } from 'react';
import { Dialog } from 'radix-ui';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { addPosition, cleanNumber } from '@/lib/positions-api';

const POSITIONS_KEY = ['positions'] as const;

/** Add something you hold. Opens from the right as a drawer. */
export function AddPositionDrawer() {
  const [open, setOpen] = useState(false);
  const [mint, setMint] = useState('');
  const [quantity, setQuantity] = useState('');
  const [entry, setEntry] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const queryClient = useQueryClient();
  const router = useRouter();

  const add = useMutation({
    mutationFn: addPosition,
    onSuccess: async (position) => {
      await queryClient.invalidateQueries({ queryKey: POSITIONS_KEY });
      setOpen(false);
      router.push(`/positions/${position.id}`);
    },
  });

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const found: Record<string, string> = {};
    const amount = cleanNumber(quantity);
    const price = entry.trim() === '' ? null : cleanNumber(entry);
    if (mint.trim() === '') found['mint'] = 'Paste the token’s mint address.';
    if (amount === null) found['quantity'] = 'Enter how many tokens you hold, above zero.';
    if (entry.trim() !== '' && price === null)
      found['entry'] = 'Enter a price above zero, or leave it empty.';
    setErrors(found);
    if (Object.keys(found).length > 0 || amount === null) return;
    add.mutate({
      mint: mint.trim(),
      quantity: amount,
      ...(price === null ? {} : { entryPriceUsd: price }),
      ...(note.trim() === '' ? {} : { note: note.trim() }),
    });
  };

  const problem =
    add.error instanceof ApiError
      ? add.error.message
      : add.isError
        ? 'Something went wrong. Try again.'
        : null;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button>Add a position</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content className="bg-surface border-line fixed inset-y-0 right-0 z-50 border-l w-full max-w-sm overflow-y-auto p-5 shadow-xl">
          <Dialog.Title className="font-display text-xl font-bold">Add a position</Dialog.Title>
          <Dialog.Description className="text-muted mt-1 text-sm">
            DegenGuard only watches this token for you. It never trades or holds anything.
          </Dialog.Description>
          <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
            <label className="block">
              <span className="text-sm font-medium">Token address</span>
              <Input
                value={mint}
                onChange={(e) => {
                  setMint(e.target.value);
                }}
                aria-invalid={!!errors['mint']}
              />
              {errors['mint'] && (
                <span role="alert" className="text-critical-fg text-sm">
                  {errors['mint']}
                </span>
              )}
            </label>
            <label className="block">
              <span className="text-sm font-medium">How many tokens you hold</span>
              <Input
                inputMode="decimal"
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                }}
                aria-invalid={!!errors['quantity']}
              />
              {errors['quantity'] && (
                <span role="alert" className="text-critical-fg text-sm">
                  {errors['quantity']}
                </span>
              )}
            </label>
            <label className="block">
              <span className="text-sm font-medium">
                Price you paid per token, in USD (optional)
              </span>
              <Input
                inputMode="decimal"
                value={entry}
                onChange={(e) => {
                  setEntry(e.target.value);
                }}
                aria-invalid={!!errors['entry']}
              />
              <span className="text-muted text-sm">Without it we cannot show profit or loss.</span>
              {errors['entry'] && (
                <span role="alert" className="text-critical-fg block text-sm">
                  {errors['entry']}
                </span>
              )}
            </label>
            <label className="block">
              <span className="text-sm font-medium">Note (optional)</span>
              <Input
                maxLength={500}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
              />
            </label>
            {problem && (
              <p role="alert" className="text-critical-fg text-sm">
                {problem}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={add.isPending}>
                {add.isPending ? 'Adding…' : 'Add position'}
              </Button>
              <Dialog.Close asChild>
                <Button variant="quiet">Cancel</Button>
              </Dialog.Close>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
