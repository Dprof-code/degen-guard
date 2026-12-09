// Score history (SCORING §9). Rows are only ever added.
import type { ScoreResult } from '@degenguard/validation';

import { Prisma, type PrismaClient } from './generated/prisma/client.js';

export type ScoreRecord = {
  tokenId: string;
  scores: ScoreResult[];
  inputsHash: string;
  /** IDs of the snapshot rows the scores were computed from. */
  snapshotRefs: object;
  isSimulated: boolean;
};

const json = (value: unknown) => value as Prisma.InputJsonValue;

/** All the scores of one analysis land together. */
export function persistScores(prisma: PrismaClient, record: ScoreRecord) {
  const { tokenId, inputsHash, snapshotRefs, isSimulated } = record;
  return prisma.$transaction(
    record.scores.map((score) =>
      prisma.tokenScore.create({
        data: {
          tokenId,
          kind: score.kind,
          value: score.value,
          status: score.status,
          label: score.label,
          confidence: score.confidence.value,
          coverage: score.coverage,
          flags: score.flags,
          overridesJson: json(score.overrides),
          method: score.method ?? null,
          positionSizeUsd: score.positionSizeUsd ?? null,
          scoringVersion: score.scoringVersion,
          inputsHash,
          snapshotRefsJson: json(snapshotRefs),
          asOf: new Date(score.asOf),
          isSimulated,
          components: {
            create: score.factors.map((factor) => ({
              factorCode: factor.code,
              weight: factor.weight,
              value: factor.value,
              contribution: factor.contribution,
              coverage: factor.coverage,
              inputsJson: json(factor.inputs),
            })),
          },
        },
      }),
    ),
  );
}
