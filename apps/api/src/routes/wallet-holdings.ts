import type { TokenHolding } from '@degenguard/solana';
import { isSolanaAddress, USER_LIMITS } from '@degenguard/shared';
import {
  holdingsQuerySchema,
  importHoldingsResponseSchema,
  importHoldingsSchema,
  walletHoldingsResponseSchema,
  type Holding,
  type ImportHoldingsResponse,
} from '@degenguard/validation';
import { Decimal } from 'decimal.js';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { requireUser } from '../auth/session.js';
import { AppError } from '../errors.js';
import { valueOf } from '../positions/present.js';
import type { WalletStore } from '../wallet/store.js';
import { tokenFor, type TokenLookup } from './token-for.js';

export type WalletHoldingsDeps = Omit<TokenLookup, 'tokenByMint'> & {
  store: WalletStore;
  /** Null when no Solana RPC is configured. */
  rpc: { getTokenHoldings: (owner: string) => Promise<TokenHolding[] | null> } | null;
  /** Asks for an analysis at the position's size, so exitability uses it. Best effort. */
  analyzeAtSize: (mint: string, sizeUsd: string) => Promise<unknown>;
};

/** A wallet can hold thousands of tokens; the page shows the most valuable of them first. */
const SHOWN = 100;

const notVerified = () =>
  new AppError(
    'ERR_WALLET_NOT_VERIFIED',
    'Prove this wallet is yours by signing in with it first.',
  );
const chainUnavailable = () =>
  new AppError(
    'ERR_PROVIDER_UNAVAILABLE',
    'We could not read that wallet just now. Try again shortly.',
  );

export const walletHoldingsRoutes =
  (deps: WalletHoldingsDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    const { store } = deps;

    app.get(
      '/wallet/holdings',
      {
        schema: {
          querystring: holdingsQuerySchema,
          response: { 200: walletHoldingsResponseSchema },
        },
      },
      async (request) => {
        const { user } = requireUser(request);
        const mine = await store.verifiedWallets(user.id);
        const { publicKey } = request.query;
        // Only wallets proven with a signature are ever read (PRD §8.3).
        if (publicKey !== undefined && !mine.includes(publicKey)) throw notVerified();
        const wanted = publicKey === undefined ? mine : [publicKey];
        if (wanted.length > 0 && deps.rpc === null) throw chainUnavailable();

        const wallets = await Promise.all(
          wanted.map(async (key) => {
            const held = await deps.rpc?.getTokenHoldings(key);
            // Null means unknown, which must not look like an empty wallet.
            if (!held) return { publicKey: key, unavailable: true, total: 0, holdings: [] };
            const [context, imported] = await Promise.all([
              store.context(held.map((h) => h.mint)),
              store.importedMints(user.id, key),
            ]);
            const rows: { sort: number; row: Holding }[] = held.map((h) => {
              const price = context.get(h.mint)?.priceUsd ?? null;
              const valueUsd = valueOf(h.quantity, price);
              return {
                sort: valueUsd === null ? -1 : new Decimal(valueUsd).toNumber(),
                row: {
                  mint: h.mint,
                  symbol: context.get(h.mint)?.symbol ?? null,
                  quantity: h.quantity,
                  valueUsd,
                  priced: valueUsd !== null,
                  imported: imported.has(h.mint),
                },
              };
            });
            rows.sort((a, b) => b.sort - a.sort || a.row.mint.localeCompare(b.row.mint));
            return {
              publicKey: key,
              unavailable: false,
              total: rows.length,
              holdings: rows.slice(0, SHOWN).map((entry) => entry.row),
            };
          }),
        );
        return { wallets };
      },
    );

    app.post(
      '/wallet/holdings/import',
      {
        schema: {
          body: importHoldingsSchema,
          response: { 201: importHoldingsResponseSchema },
        },
      },
      async (request, reply) => {
        const { user } = requireUser(request);
        const { publicKey, mints } = request.body;
        if (!(await store.verifiedWallets(user.id)).includes(publicKey)) throw notVerified();
        if (deps.rpc === null) throw chainUnavailable();
        // The amounts come from the chain now, never from the request.
        const held = await deps.rpc.getTokenHoldings(publicKey);
        if (!held) throw chainUnavailable();

        const result: ImportHoldingsResponse = { positions: [], skipped: [] };
        const wanted = [...new Set(mints)];
        const lookup = { ...deps, tokenByMint: store.tokenByMint };

        // Unknown tokens are analyzed first, side by side, so a long list does not wait in a row.
        const resolved = await Promise.all(
          wanted.map(async (mint) => {
            const holding = held.find((h) => h.mint === mint);
            if (!holding || !isSolanaAddress(mint))
              return { ok: false as const, mint, skip: 'not_held' as const };
            try {
              return { ok: true as const, mint, holding, token: await tokenFor(lookup, mint) };
            } catch (error) {
              const unsupported =
                error instanceof AppError && error.code === 'ERR_TOKEN_NOT_SUPPORTED';
              return {
                ok: false as const,
                mint,
                skip: unsupported ? ('not_supported' as const) : ('unavailable' as const),
              };
            }
          }),
        );

        let open = await store.count(user.id);
        for (const item of resolved) {
          if (!item.ok) {
            result.skipped.push({ mint: item.mint, reason: item.skip });
            continue;
          }
          const already = (await store.importedMints(user.id, publicKey)).has(item.mint);
          if (!already && open >= USER_LIMITS.positions) {
            result.skipped.push({ mint: item.mint, reason: 'limit' });
            continue;
          }
          const { position, created } = await store.importPosition(
            user.id,
            item.token.id,
            publicKey,
            item.holding.quantity,
          );
          if (created) open += 1;
          result.positions.push(position);
          if (position.exitSizeUsd !== null) {
            await deps.analyzeAtSize(item.mint, position.exitSizeUsd).catch(() => undefined);
          }
        }
        return reply.code(201).send(result);
      },
    );

    done();
  };
