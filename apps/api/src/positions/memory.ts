import { randomUUID } from 'node:crypto';

import type { PositionDetail } from '@degenguard/validation';

import { pnlOf, valueOf } from './present.js';
import type { PositionStore } from './store.js';

type Stored = PositionDetail & { userId: string };

/** In-memory stand-in so route tests need no database. Prices come from `setPrice`. */
export function memoryPositionStore() {
  const tokens = new Map<string, { id: string; mint: string }>();
  const prices = new Map<string, string>();
  const positions = new Map<string, Stored>();

  const mine = (userId: string, id: string) => {
    const found = positions.get(id);
    return found?.userId === userId ? found : undefined;
  };
  const strip = (stored: Stored): PositionDetail => {
    const { userId, ...rest } = stored;
    return userId ? rest : rest;
  };
  const reprice = (p: Stored): Stored => {
    const priceUsd = prices.get(p.mint) ?? null;
    return {
      ...p,
      priceUsd,
      valueUsd: valueOf(p.quantity, priceUsd),
      pnl: pnlOf(p.quantity, p.entryPriceUsd, priceUsd),
      exitSizeUsd: valueOf(p.quantity, priceUsd),
    };
  };

  const store: PositionStore = {
    tokenByMint: (mint) => Promise.resolve(tokens.get(mint) ?? null),
    count: (userId) =>
      Promise.resolve(
        [...positions.values()].filter((p) => p.userId === userId && p.status === 'OPEN').length,
      ),
    create(userId, tokenId, input) {
      const token = [...tokens.values()].find((t) => t.id === tokenId);
      const created = reprice({
        id: randomUUID(),
        userId,
        mint: token?.mint ?? '',
        symbol: null,
        name: null,
        source: 'manual',
        quantity: input.quantity,
        entryPriceUsd: input.entryPriceUsd ?? null,
        openedAt: input.openedAt ?? null,
        note: input.note ? input.note : null,
        status: 'OPEN',
        exitSizeUsd: null,
        createdAt: '2026-12-09T12:00:00.000Z',
        priceUsd: null,
        valueUsd: null,
        pnl: null,
        priceObservedAt: null,
        exit: null,
        exitability: null,
      });
      positions.set(created.id, created);
      return Promise.resolve(strip(created));
    },
    list: (userId) =>
      Promise.resolve(
        [...positions.values()]
          .filter((p) => p.userId === userId && p.status === 'OPEN')
          .map((p) => strip(reprice(p))),
      ),
    get(userId, id) {
      const found = mine(userId, id);
      return Promise.resolve(found ? strip(reprice(found)) : null);
    },
    update(userId, id, patch) {
      const found = mine(userId, id);
      if (found?.status !== 'OPEN') return Promise.resolve(null);
      const next = reprice({ ...found, ...patch });
      positions.set(id, next);
      return Promise.resolve(strip(next));
    },
    close(userId, id) {
      const found = mine(userId, id);
      if (found?.status !== 'OPEN') return Promise.resolve(false);
      positions.set(id, { ...found, status: 'CLOSED' });
      return Promise.resolve(true);
    },
  };

  return {
    store,
    knowToken(mint: string) {
      const token = { id: randomUUID(), mint };
      tokens.set(mint, token);
      return token;
    },
    setPrice: (mint: string, priceUsd: string) => prices.set(mint, priceUsd),
  };
}
