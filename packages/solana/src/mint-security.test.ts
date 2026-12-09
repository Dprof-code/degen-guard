import { describe, expect, it, vi } from 'vitest';

import { createSolanaRpc, type RpcFailure } from './mint-security.js';

const MINT = 'So11111111111111111111111111111111111111112';
const URL_WITH_KEY = 'https://rpc.example.test/?api-key=fake';

// Hand-written in the jsonParsed shape; real recordings are checked in contract.test.ts.
const account = (info: object, program = 'spl-token') => ({
  data: {
    program,
    parsed: {
      type: 'mint',
      info: { decimals: 6, supply: '1000', mintAuthority: null, freezeAuthority: null, ...info },
    },
  },
});

const fee = (older: number, newer: number) => ({
  extension: 'transferFeeConfig',
  state: {
    olderTransferFee: { transferFeeBasisPoints: older },
    newerTransferFee: { transferFeeBasisPoints: newer },
  },
});

function setup(reply: () => Promise<Response>) {
  const failures: RpcFailure[] = [];
  const limiter = {
    acquire: vi.fn(() => Promise.resolve({ ok: true })),
    pause: vi.fn(() => Promise.resolve()),
  };
  const rpc = createSolanaRpc({
    url: URL_WITH_KEY,
    limiter,
    onFailure: (failure) => failures.push(failure),
    fetch: () => reply(),
  });
  return { rpc, failures, limiter };
}

const answering = (value: unknown) => () =>
  Promise.resolve(Response.json({ jsonrpc: '2.0', id: 1, result: { value } }));

const read = async (value: unknown) => setup(answering(value)).rpc.getMintSecurity(MINT);

describe('getMintSecurity', () => {
  it('reads revoked and active authorities of an SPL mint', async () => {
    expect(await read(account({ freezeAuthority: MINT }))).toMatchObject({
      program: 'spl',
      mintAuthority: 'revoked',
      freezeAuthority: 'active',
      decimals: 6,
      supply: '1000',
      token2022: null,
    });
  });

  it('reads the Token-2022 extensions that matter', async () => {
    const extensions = [
      { extension: 'permanentDelegate', state: { delegate: MINT } },
      { extension: 'transferHook', state: { programId: MINT } },
      fee(100, 600),
      { extension: 'tokenMetadata', state: {} },
    ];

    expect(await read(account({ extensions }, 'spl-token-2022'))).toMatchObject({
      program: 'token2022',
      token2022: {
        permanentDelegate: true,
        transferHook: true,
        transferFeeBps: 600,
        extensions: ['permanentDelegate', 'transferHook', 'transferFeeConfig', 'tokenMetadata'],
      },
    });
  });

  it('treats an unset delegate or hook as absent', async () => {
    const extensions = [
      { extension: 'permanentDelegate', state: { delegate: null } },
      { extension: 'transferHook', state: { programId: null } },
    ];

    expect(await read(account({ extensions }, 'spl-token-2022'))).toMatchObject({
      token2022: { permanentDelegate: false, transferHook: false, transferFeeBps: null },
    });
  });

  it('answers null rather than "absent" for an unreadable extension', async () => {
    const extensions = [{ extension: 'permanentDelegate', state: { something: 1 } }];
    const { rpc, failures } = setup(answering(account({ extensions }, 'spl-token-2022')));

    expect(await rpc.getMintSecurity(MINT)).toBeNull();
    expect(failures).toEqual([{ kind: 'invalid_response', httpStatus: 200 }]);
  });

  it.each([
    ['a missing account', null],
    ['a wallet', { data: ['', 'base64'] }],
  ])('answers null without a failure for %s', async (_name, value) => {
    const { rpc, failures } = setup(answering(value));

    expect(await rpc.getMintSecurity(MINT)).toBeNull();
    expect(failures).toEqual([]);
  });

  it.each([
    ['TimeoutError', 'timeout'],
    ['TypeError', 'network'],
  ])('returns null on a %s and keeps the URL out of the record', async (name, kind) => {
    const error = Object.assign(new Error(`failed ${URL_WITH_KEY}`), { name });
    const { rpc, failures } = setup(() => Promise.reject(error));

    expect(await rpc.getMintSecurity(MINT)).toBeNull();
    expect(failures).toEqual([{ kind }]);
  });

  it('pauses the limiter on a 429', async () => {
    const { rpc, limiter, failures } = setup(() =>
      Promise.resolve(new Response('', { status: 429 })),
    );

    expect(await rpc.getMintSecurity(MINT)).toBeNull();
    expect(limiter.pause).toHaveBeenCalledWith(30_000);
    expect(failures).toEqual([{ kind: 'rate_limited', httpStatus: 429 }]);
  });

  it('returns null for a JSON-RPC error or an invalid address', async () => {
    const { rpc } = setup(() => Promise.resolve(Response.json({ error: { code: -32602 } })));

    expect(await rpc.getMintSecurity(MINT)).toBeNull();
    expect(await rpc.getMintSecurity('not an address')).toBeNull();
  });

  it('refuses a SIM- mint unless replay turned simulated on', async () => {
    const reply = () => Promise.resolve(Response.json({ result: { value: account({}) } }));
    const live = setup(reply);
    expect(await live.rpc.getMintSecurity(`SIM-${MINT}`)).toBeNull();

    const replay = createSolanaRpc({
      url: URL_WITH_KEY,
      simulated: true,
      limiter: { acquire: () => Promise.resolve({ ok: true }), pause: () => Promise.resolve() },
      fetch: reply,
    });
    expect(await replay.getMintSecurity(`SIM-${MINT}`)).not.toBeNull();
    expect(await replay.getMintSecurity('SIM-not an address')).toBeNull();
  });
});
