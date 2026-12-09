import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createRecordingWriter } from './capture.js';

const KEY = 'test-key-not-real';
const MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const CG = 'https://pro-api.coingecko.com/api/v3';

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dg-record-'));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const writer = (body: unknown, status = 200) =>
  createRecordingWriter({
    directory,
    secrets: [KEY],
    fetch: () => Promise.resolve(new Response(JSON.stringify(body), { status })),
    now: () => new Date('2026-12-09T10:00:00Z'),
  });

const read = async (provider: string, file: string) =>
  readFile(join(directory, provider, file), 'utf8');

describe('createRecordingWriter', () => {
  it('saves the body with its fetch time and leaves headers out', async () => {
    const recording = writer({ data: { id: 'x' } });
    const response = await recording.fetchFor('coingecko')(
      `${CG}/onchain/networks/solana/tokens/${MINT}/info`,
      { headers: { 'x-cg-pro-api-key': KEY } },
    );

    // The caller still gets a readable response.
    await expect(response.json()).resolves.toEqual({ data: { id: 'x' } });
    const text = await read('coingecko', '00001-token_info.json');
    expect(text).not.toContain(KEY);
    expect(JSON.parse(text)).toEqual({
      sequence: 1,
      provider: 'coingecko',
      kind: 'token_info',
      request: { path: `/onchain/networks/solana/tokens/${MINT}/info`, query: {} },
      fetchedAt: '2026-12-09T10:00:00.000Z',
      status: 200,
      body: { data: { id: 'x' } },
    });
  });

  it('does not record the account usage call', async () => {
    const recording = writer({ plan: 'Analyst' });
    await recording.fetchFor('coingecko')(`${CG}/key`);
    await expect(readdir(directory)).resolves.toEqual([]);
  });

  it('keeps the RPC call but never the RPC address', async () => {
    const recording = writer({ result: { value: null } });
    await recording.fetchFor('solana')('https://rpc.example.com/?api-key=fake', {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', method: 'getAccountInfo', params: [MINT] }),
    });

    const text = await read('solana', '00001-mint_account.json');
    expect(text).not.toContain('rpc.example.com');
    expect(JSON.parse(text)).toMatchObject({
      request: { method: 'getAccountInfo', params: [MINT] },
    });
  });

  it('refuses to save a response that echoes a key', async () => {
    const recording = writer({ error: `bad key ${KEY}` }, 401);
    await recording.fetchFor('jupiter')('https://api.jup.ag/swap/v1/quote?amount=1');

    await expect(readdir(directory)).resolves.toEqual([]);
    expect(recording.summary().problems).toHaveLength(1);
  });

  it('keeps error answers and counts them', async () => {
    const recording = writer({ errorCode: 'NO_ROUTES_FOUND' }, 400);
    await recording.fetchFor('jupiter')('https://api.jup.ag/swap/v1/quote?amount=1');

    expect(recording.summary()).toEqual({ saved: { quote: 1 }, non200: 1, problems: [] });
  });
});
