// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { Thesis } from '@degenguard/validation';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { readLatestThesis, saveThesis } from '../src/theses.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_theses_${String(process.pid)}`;
const testUrl = Object.assign(new URL(adminUrl), { pathname: `/${database}` }).toString();

let admin: PrismaClient;
let prisma: PrismaClient;
let tokenId: string;

beforeAll(async () => {
  admin = createPrismaClient(adminUrl);
  await admin.$executeRawUnsafe(`CREATE DATABASE ${database}`);
  execSync('pnpm exec prisma migrate deploy', {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'pipe',
  });
  prisma = createPrismaClient(testUrl);
  const token = await prisma.token.create({
    data: { mint: 'mint', source: 'coingecko', observedAt: new Date() },
  });
  tokenId = token.id;
});

afterAll(async () => {
  await prisma.$disconnect();
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.$disconnect();
});

const thesis: Thesis = {
  state: 'ACTIVE',
  reasons: [],
  entryZone: { low: '1.01', high: '1.05' },
  rationale: [{ kind: 'factor', code: 'E1', text: 'Momentum' }],
  confirmations: [{ key: 'safety', label: 'Safety', met: null }],
  invalidations: [{ key: 'critical', label: 'A critical warning appears' }],
  referenceLevels: [{ label: 'Recent high', priceUsd: '1.2' }],
  baseline: { entry: 70, liquidityUsd: null, swingLowUsd: '1', warningFlags: [] },
  lowEntryStreak: 0,
  createdAt: '2026-12-09T12:00:00.000Z',
  expiresAt: '2026-12-10T12:00:00.000Z',
  scoringVersion: '2026.12-v1',
};

const record = { thesis, inputsHash: 'abc', isSimulated: false };

describe('stored setups', () => {
  it('reads back what was saved, then its new state', async () => {
    expect(await readLatestThesis(prisma, 'mint', false)).toBeNull();
    await saveThesis(prisma, { ...record, tokenId, id: null });

    const stored = await readLatestThesis(prisma, 'mint', false);
    expect(stored?.thesis).toEqual(thesis);

    const ended: Thesis = {
      ...thesis,
      state: 'INVALIDATED',
      reasons: ['Safety'],
      lowEntryStreak: 1,
    };
    await saveThesis(prisma, { ...record, tokenId, id: stored?.id ?? null, thesis: ended });
    expect((await readLatestThesis(prisma, 'mint', false))?.thesis).toEqual(ended);
    expect(await prisma.tradingThesis.count()).toBe(1);
  });

  it('keeps simulated setups apart from live ones', async () => {
    expect(await readLatestThesis(prisma, 'mint', true)).toBeNull();
  });
});
