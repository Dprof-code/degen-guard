// Stored setups (SCORING §7). One row per setup, updated as its state moves.
import { thesisSchema, type Thesis } from '@degenguard/validation';

import { Prisma, type PrismaClient } from './generated/prisma/client.js';

const json = (value: unknown) =>
  value === null ? Prisma.JsonNull : (value as Prisma.InputJsonValue);

/** The most recent setup of a token, or null when it never had one. */
export async function readLatestThesis(
  prisma: PrismaClient,
  mint: string,
  isSimulated: boolean,
): Promise<{ id: string; thesis: Thesis } | null> {
  const row = await prisma.tradingThesis.findFirst({
    where: { token: { mint }, isSimulated },
    orderBy: { createdAt: 'desc' },
  });
  if (!row) return null;
  const thesis = thesisSchema.parse({
    state: row.state,
    reasons: row.reasons,
    entryZone: row.entryZoneJson,
    rationale: row.rationaleJson,
    confirmations: row.confirmationsJson,
    invalidations: row.invalidationsJson,
    referenceLevels: row.referenceLevelsJson,
    baseline: row.baselineJson,
    lowEntryStreak: row.lowEntryStreak,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    scoringVersion: row.scoringVersion,
  });
  return { id: row.id, thesis };
}

export type ThesisRecord = {
  tokenId: string;
  /** Set to update an existing setup. */
  id: string | null;
  thesis: Thesis;
  inputsHash: string;
  isSimulated: boolean;
};

export function saveThesis(prisma: PrismaClient, record: ThesisRecord) {
  const { thesis, id, tokenId, inputsHash, isSimulated } = record;
  if (thesis.createdAt === null || thesis.expiresAt === null) {
    throw new Error('only a real setup is stored');
  }
  const current = {
    state: thesis.state,
    reasons: thesis.reasons,
    entryZoneJson: json(thesis.entryZone),
    confirmationsJson: json(thesis.confirmations),
    lowEntryStreak: thesis.lowEntryStreak,
  };
  if (id !== null) return prisma.tradingThesis.update({ where: { id }, data: current });
  return prisma.tradingThesis.create({
    data: {
      ...current,
      tokenId,
      rationaleJson: json(thesis.rationale),
      invalidationsJson: json(thesis.invalidations),
      referenceLevelsJson: json(thesis.referenceLevels),
      baselineJson: json(thesis.baseline),
      scoringVersion: thesis.scoringVersion,
      inputsHash,
      createdAt: new Date(thesis.createdAt),
      expiresAt: new Date(thesis.expiresAt),
      isSimulated,
    },
  });
}
