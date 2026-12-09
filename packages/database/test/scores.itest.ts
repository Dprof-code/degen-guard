// Needs a running Postgres. Works in a throwaway database created and dropped here.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { ScoreResult } from '@degenguard/validation';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { persistScores } from '../src/scores.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const adminUrl = process.env['DATABASE_URL'];
if (!adminUrl) throw new Error('DATABASE_URL is not set');
const database = `degenguard_scores_${String(process.pid)}`;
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

const score: ScoreResult = {
  kind: 'exitability',
  value: null,
  status: 'INSUFFICIENT_DATA',
  label: 'No estimate',
  confidence: { value: 0, label: 'low' },
  coverage: 0.4,
  factors: [
    {
      code: 'X1',
      name: 'Execution cost',
      weight: 60,
      value: null,
      contribution: null,
      coverage: 0,
      inputs: [],
    },
  ],
  overrides: [],
  flags: ['NEW_POOL'],
  method: 'bonding_curve',
  positionSizeUsd: 500,
  scoringVersion: '2026.12-v1',
  asOf: '2026-12-09T12:00:00.000Z',
};

const record = () => ({
  tokenId,
  scores: [score, { ...score, kind: 'safety' as const, value: 54 }],
  inputsHash: 'abc',
  snapshotRefs: { tokenSnapshotId: 'id' },
  isSimulated: false,
});

describe('persistScores', () => {
  it('stores each score with its factors, keeping a missing value missing', async () => {
    await persistScores(prisma, record());

    const rows = await prisma.tokenScore.findMany({
      include: { components: true },
      orderBy: { kind: 'asc' },
    });
    expect(rows.map((row) => [row.kind, row.value])).toEqual([
      ['safety', 54],
      ['exitability', null],
    ]);
    expect(rows[1]).toMatchObject({
      status: 'INSUFFICIENT_DATA',
      method: 'bonding_curve',
      flags: ['NEW_POOL'],
      inputsHash: 'abc',
      scoringVersion: '2026.12-v1',
      isSimulated: false,
    });
    expect(rows[1]?.components).toMatchObject([{ factorCode: 'X1', value: null }]);
  });

  it('adds rows on a repeat instead of changing them', async () => {
    await persistScores(prisma, record());
    expect(await prisma.tokenScore.count()).toBe(4);
  });
});
