import { USER_LIMITS } from '@degenguard/shared';
import type { TokenHolding } from '@degenguard/solana';
import type { PositionView } from '@degenguard/validation';
import { describe, expect, it } from 'vitest';

import { buildApp } from '../app.js';
import { memoryAuthStore, memoryKeyValue } from '../auth/memory.js';
import { pnlOf, valueOf } from '../positions/present.js';
import { fakeSystem } from '../test-support.js';
import type { WalletStore } from '../wallet/store.js';

const ORIGIN = 'http://localhost:3000';
const WALLET = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const OTHER_WALLET = '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9';
const KNOWN = 'So11111111111111111111111111111111111111112';
const SPAM = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const BIG = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const UNSUPPORTED = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const NOT_HELD = '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';

const holding = (mint: string, quantity: string): TokenHolding => ({
  mint,
  amountRaw: '1',
  decimals: 0,
  quantity,
  program: 'spl',
  observedAt: new Date('2026-12-09T12:00:00Z'),
});

async function setup(
  options: { holdings?: TokenHolding[] | null; noRpc?: boolean; startPositions?: number } = {},
) {
  const verified = new Map<string, string[]>();
  const tokens = new Map<string, { id: string }>([
    [KNOWN, { id: 't-known' }],
    [BIG, { id: 't-big' }],
  ]);
  const prices = new Map([
    [KNOWN, '0.5'],
    [BIG, '2'],
  ]);
  const positions: (PositionView & { userId: string; wallet: string })[] = [];
  let open = options.startPositions ?? 0;
  const analyzed: { mint: string; sizeUsd: string }[] = [];

  const store: WalletStore = {
    verifiedWallets: (userId) => Promise.resolve(verified.get(userId) ?? []),
    context: (mints) =>
      Promise.resolve(
        new Map(
          mints.flatMap((mint) =>
            tokens.has(mint)
              ? [
                  [
                    mint,
                    {
                      tokenId: tokens.get(mint)?.id ?? '',
                      symbol: mint === KNOWN ? 'WSOL' : null,
                      priceUsd: prices.get(mint) ?? null,
                      priceObservedAt: null,
                    },
                  ] as const,
                ]
              : [],
          ),
        ),
      ),
    importedMints: (userId, key) =>
      Promise.resolve(
        new Set(
          positions.filter((p) => p.userId === userId && p.wallet === key).map((p) => p.mint),
        ),
      ),
    tokenByMint: (mint) => Promise.resolve(tokens.get(mint) ?? null),
    count: () => Promise.resolve(open),
    importPosition(userId, tokenId, key, quantity) {
      const mint = [...tokens].find(([, t]) => t.id === tokenId)?.[0] ?? '';
      const found = positions.find(
        (p) => p.userId === userId && p.wallet === key && p.mint === mint,
      );
      const price = prices.get(mint) ?? null;
      const view: PositionView = {
        id:
          found?.id ?? `0193a000-0000-7000-8000-${String(positions.length + 1).padStart(12, '0')}`,
        mint,
        symbol: null,
        name: null,
        source: 'wallet',
        quantity,
        entryPriceUsd: null,
        openedAt: null,
        note: null,
        status: 'OPEN',
        exitSizeUsd: valueOf(quantity, price),
        createdAt: '2026-12-09T12:00:00.000Z',
        priceUsd: price,
        valueUsd: valueOf(quantity, price),
        pnl: pnlOf(quantity, null, price),
      };
      if (found) Object.assign(found, view);
      else {
        positions.push({ ...view, userId, wallet: key });
        open += 1;
      }
      return Promise.resolve({ position: view, created: !found });
    },
  };

  const sent: { text: string }[] = [];
  const app = await buildApp({
    logger: false,
    isProduction: false,
    system: fakeSystem(),
    auth: {
      store: memoryAuthStore().store,
      kv: memoryKeyValue(),
      mail: (email) => {
        sent.push(email);
        return Promise.resolve();
      },
      now: () => new Date('2026-12-09T12:00:00Z'),
      isProduction: false,
      adminEmails: [],
      appUrl: ORIGIN,
    },
    holdings: {
      store,
      rpc: options.noRpc
        ? null
        : {
            getTokenHoldings: (owner) =>
              Promise.resolve(
                owner === WALLET
                  ? options.holdings === undefined
                    ? [holding(SPAM, '5'), holding(KNOWN, '1000'), holding(BIG, '10')]
                    : options.holdings
                  : [],
              ),
          },
      enqueueAnalysis: (data) => {
        // The worker "finishes" analysis of mints that can be analyzed.
        if (data.mint !== UNSUPPORTED) tokens.set(data.mint, { id: `t-${data.mint.slice(0, 4)}` });
        return Promise.resolve();
      },
      readRedis: (key) =>
        Promise.resolve(
          key.includes(UNSUPPORTED) ? JSON.stringify({ outcome: 'not_supported' }) : null,
        ),
      analyzeAtSize: (mint, sizeUsd) => {
        analyzed.push({ mint, sizeUsd });
        return Promise.resolve();
      },
      waitMs: 60,
      pollMs: 10,
    },
  });
  const request = (method: 'GET' | 'POST', url: string, cookie?: string, payload?: object) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      ...(payload ? { payload } : {}),
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
    });
  const signIn = async (email: string, wallets: string[] = []) => {
    await request('POST', '/auth/email/start', undefined, { email });
    const code = /code is (\d{6})/.exec(sent.at(-1)?.text ?? '')?.[1] ?? '';
    const response = await request('POST', '/auth/email/verify', undefined, { email, code });
    const cookie = `dg_session=${String(response.cookies[0]?.value)}`;
    const me = await request('GET', '/me', cookie);
    const id = me.json<{ user: { id: string } }>().user.id;
    verified.set(id, wallets);
    return cookie;
  };
  const code = (response: { json: () => unknown }) =>
    (response.json() as { error: { code: string } }).error.code;
  return { app, request, signIn, positions, analyzed, code };
}

type Holdings = {
  wallets: {
    publicKey: string;
    unavailable: boolean;
    total: number;
    holdings: {
      mint: string;
      symbol: string | null;
      quantity: string;
      valueUsd: string | null;
      priced: boolean;
      imported: boolean;
    }[];
  }[];
};
type Imported = { positions: PositionView[]; skipped: { mint: string; reason: string }[] };

describe('GET /wallet/holdings', () => {
  it('needs a session', async () => {
    const { app, request } = await setup();
    expect((await request('GET', '/wallet/holdings')).statusCode).toBe(401);
    await app.close();
  });

  it('shows no wallets for a user who proved none', async () => {
    const { app, request, signIn } = await setup();
    const cookie = await signIn('a@example.com');
    expect((await request('GET', '/wallet/holdings', cookie)).json<Holdings>().wallets).toEqual([]);
    await app.close();
  });

  it('lists holdings with priced ones first, and unpriced ones as unpriced, not zero', async () => {
    const { app, request, signIn } = await setup();
    const cookie = await signIn('a@example.com', [WALLET]);
    const { wallets } = (await request('GET', '/wallet/holdings', cookie)).json<Holdings>();
    expect(wallets).toHaveLength(1);
    expect(wallets[0]).toMatchObject({ publicKey: WALLET, unavailable: false, total: 3 });
    expect(wallets[0]?.holdings.map((h) => h.mint)).toEqual([KNOWN, BIG, SPAM]);
    expect(wallets[0]?.holdings[0]).toMatchObject({
      symbol: 'WSOL',
      valueUsd: '500.00',
      priced: true,
      imported: false,
    });
    expect(wallets[0]?.holdings[2]).toMatchObject({ valueUsd: null, priced: false });
    await app.close();
  });

  it('rejects a wallet the user did not prove (ERR_WALLET_NOT_VERIFIED)', async () => {
    const { app, request, signIn, code } = await setup();
    const cookie = await signIn('a@example.com', [WALLET]);
    const response = await request('GET', `/wallet/holdings?publicKey=${OTHER_WALLET}`, cookie);
    expect(response.statusCode).toBe(403);
    expect(code(response)).toBe('ERR_WALLET_NOT_VERIFIED');
    await app.close();
  });

  it('marks a wallet unavailable, not empty, when the chain cannot be read', async () => {
    const { app, request, signIn } = await setup({ holdings: null });
    const cookie = await signIn('a@example.com', [WALLET]);
    const { wallets } = (await request('GET', '/wallet/holdings', cookie)).json<Holdings>();
    expect(wallets[0]).toMatchObject({ unavailable: true, total: 0, holdings: [] });
    await app.close();
  });

  it('answers 503 when no RPC is configured', async () => {
    const { app, request, signIn, code } = await setup({ noRpc: true });
    const cookie = await signIn('a@example.com', [WALLET]);
    expect(code(await request('GET', '/wallet/holdings', cookie))).toBe('ERR_PROVIDER_UNAVAILABLE');
    await app.close();
  });
});

describe('POST /wallet/holdings/import', () => {
  it('rejects an unverified wallet', async () => {
    const { app, request, signIn, code } = await setup();
    const cookie = await signIn('a@example.com', [WALLET]);
    const response = await request('POST', '/wallet/holdings/import', cookie, {
      publicKey: OTHER_WALLET,
      mints: [KNOWN],
    });
    expect(response.statusCode).toBe(403);
    expect(code(response)).toBe('ERR_WALLET_NOT_VERIFIED');
    await app.close();
  });

  it('creates positions with no entry price and no profit or loss, using the amount on the chain', async () => {
    const { app, request, signIn, analyzed } = await setup();
    const cookie = await signIn('a@example.com', [WALLET]);
    const response = await request('POST', '/wallet/holdings/import', cookie, {
      publicKey: WALLET,
      mints: [KNOWN, BIG],
    });
    expect(response.statusCode).toBe(201);
    const body = response.json<Imported>();
    expect(body.skipped).toEqual([]);
    expect(body.positions).toHaveLength(2);
    for (const p of body.positions) {
      expect(p).toMatchObject({ source: 'wallet', entryPriceUsd: null, pnl: null });
    }
    expect(body.positions.find((p) => p.mint === KNOWN)).toMatchObject({
      quantity: '1000',
      valueUsd: '500.00',
    });
    expect(analyzed).toContainEqual({ mint: KNOWN, sizeUsd: '500.00' });
    await app.close();
  });

  it('imports an unknown token after analyzing it', async () => {
    const { app, request, signIn } = await setup();
    const cookie = await signIn('a@example.com', [WALLET]);
    const response = await request('POST', '/wallet/holdings/import', cookie, {
      publicKey: WALLET,
      mints: [SPAM],
    });
    const body = response.json<Imported>();
    expect(body.positions).toHaveLength(1);
    expect(body.positions[0]).toMatchObject({ mint: SPAM, quantity: '5', valueUsd: null });
    await app.close();
  });

  it('skips a token that is not held, one we cannot analyze, and says why', async () => {
    const { app, request, signIn } = await setup({
      holdings: [holding(KNOWN, '1000'), holding(UNSUPPORTED, '3')],
    });
    const cookie = await signIn('a@example.com', [WALLET]);
    const response = await request('POST', '/wallet/holdings/import', cookie, {
      publicKey: WALLET,
      mints: [KNOWN, NOT_HELD, UNSUPPORTED],
    });
    const body = response.json<Imported>();
    expect(body.positions.map((p) => p.mint)).toEqual([KNOWN]);
    expect(body.skipped).toEqual(
      expect.arrayContaining([
        { mint: NOT_HELD, reason: 'not_held' },
        { mint: UNSUPPORTED, reason: 'not_supported' },
      ]),
    );
    await app.close();
  });

  it('importing again updates the position instead of adding another', async () => {
    const { app, request, signIn, positions } = await setup();
    const cookie = await signIn('a@example.com', [WALLET]);
    const payload = { publicKey: WALLET, mints: [KNOWN] };
    await request('POST', '/wallet/holdings/import', cookie, payload);
    await request('POST', '/wallet/holdings/import', cookie, payload);
    expect(positions).toHaveLength(1);
    const list = (await request('GET', '/wallet/holdings', cookie)).json<Holdings>();
    expect(list.wallets[0]?.holdings.find((h) => h.mint === KNOWN)?.imported).toBe(true);
    await app.close();
  });

  it('stops at the position limit and reports the rest as skipped', async () => {
    const { app, request, signIn } = await setup({ startPositions: USER_LIMITS.positions });
    const cookie = await signIn('a@example.com', [WALLET]);
    const response = await request('POST', '/wallet/holdings/import', cookie, {
      publicKey: WALLET,
      mints: [KNOWN],
    });
    expect(response.json<Imported>()).toEqual({
      positions: [],
      skipped: [{ mint: KNOWN, reason: 'limit' }],
    });
    await app.close();
  });

  it('refuses no mints and more than ten', async () => {
    const { app, request, signIn } = await setup();
    const cookie = await signIn('a@example.com', [WALLET]);
    expect(
      (await request('POST', '/wallet/holdings/import', cookie, { publicKey: WALLET, mints: [] }))
        .statusCode,
    ).toBe(422);
    const many = Array.from({ length: 11 }, (_, i) => `Mint${String(i)}`);
    expect(
      (await request('POST', '/wallet/holdings/import', cookie, { publicKey: WALLET, mints: many }))
        .statusCode,
    ).toBe(422);
    await app.close();
  });
});
