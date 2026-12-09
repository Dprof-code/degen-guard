import { describe, expect, it } from 'vitest';

import { createSolanaRpc, toDecimalString, type RpcFailure } from './mint-security.js';

const OWNER = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const MINT_A = 'So11111111111111111111111111111111111111112';
const MINT_B = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const account = (mint: string, amount: string, decimals: number) => ({
  pubkey: 'x',
  account: {
    data: {
      program: 'spl-token',
      parsed: { type: 'account', info: { mint, owner: OWNER, tokenAmount: { amount, decimals } } },
    },
  },
});
const ok = (value: unknown[]) =>
  new Response(JSON.stringify({ jsonrpc: '2.0', result: { value } }));

function setup(answers: (Response | Error)[]) {
  const failures: RpcFailure[] = [];
  const calls: { method: string; programId: string }[] = [];
  const rpc = createSolanaRpc({
    url: 'https://rpc.example/?api-key=SECRET',
    limiter: { acquire: () => Promise.resolve({ ok: true }), pause: () => Promise.resolve() },
    onFailure: (f) => failures.push(f),
    now: () => Date.parse('2026-12-09T12:00:00Z'),
    fetch: ((_url: string, init: RequestInit) => {
      const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
        method: string;
        params: [string, { programId: string }];
      };
      calls.push({ method: body.method, programId: body.params[1].programId });
      const next = answers[calls.length - 1];
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    }) as unknown as typeof fetch,
  });
  return { rpc, failures, calls };
}

describe('getTokenHoldings', () => {
  it('reads both token programs, adds up accounts of one mint and drops empty ones', async () => {
    const { rpc, calls } = setup([
      ok([
        account(MINT_A, '1500000000', 9),
        account(MINT_A, '500000000', 9),
        account(MINT_B, '0', 6),
      ]),
      ok([account(MINT_B, '2500000', 6)]),
    ]);
    const holdings = await rpc.getTokenHoldings(OWNER);
    expect(calls.map((c) => c.method)).toEqual([
      'getTokenAccountsByOwner',
      'getTokenAccountsByOwner',
    ]);
    expect(calls.map((c) => c.programId)).toEqual([
      'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
    ]);
    expect(holdings).toEqual([
      {
        mint: MINT_A,
        amountRaw: '2000000000',
        decimals: 9,
        quantity: '2',
        program: 'spl',
        observedAt: new Date('2026-12-09T12:00:00Z'),
      },
      {
        mint: MINT_B,
        amountRaw: '2500000',
        decimals: 6,
        quantity: '2.5',
        program: 'token2022',
        observedAt: new Date('2026-12-09T12:00:00Z'),
      },
    ]);
  });

  it('gives an empty list for a wallet that holds nothing, which is not the same as unknown', async () => {
    const { rpc } = setup([ok([]), ok([])]);
    expect(await rpc.getTokenHoldings(OWNER)).toEqual([]);
  });

  it('is null, not a partial list, when the second program cannot be read, and names the method', async () => {
    const { rpc, failures } = setup([
      ok([account(MINT_A, '1', 0)]),
      new Response('', { status: 503 }),
    ]);
    expect(await rpc.getTokenHoldings(OWNER)).toBeNull();
    expect(failures).toEqual([
      { kind: 'http_error', httpStatus: 503, method: 'getTokenAccountsByOwner' },
    ]);
    expect(JSON.stringify(failures)).not.toContain('SECRET');
  });

  it('is null on a timeout or an answer in the wrong shape', async () => {
    const timeout = Object.assign(new Error('t'), { name: 'TimeoutError' });
    expect(await setup([timeout]).rpc.getTokenHoldings(OWNER)).toBeNull();
    const bad = setup([new Response(JSON.stringify({ result: { value: [{ nope: 1 }] } }))]);
    expect(await bad.rpc.getTokenHoldings(OWNER)).toBeNull();
    expect(bad.failures[0]).toMatchObject({
      kind: 'invalid_response',
      method: 'getTokenAccountsByOwner',
    });
  });

  it('refuses something that is not an address without calling out', async () => {
    const { rpc, calls } = setup([]);
    expect(await rpc.getTokenHoldings('not-an-address')).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe('toDecimalString', () => {
  it.each([
    [12535511518525n, 4, '1253551151.8525'],
    [5n, 9, '0.000000005'],
    [1000000n, 6, '1'],
    [42n, 0, '42'],
    [123456789012345678901234n, 18, '123456.789012345678901234'],
  ])('%s with %s decimals is %s', (amount, decimals, expected) => {
    expect(toDecimalString(amount, decimals)).toBe(expected);
  });
});
