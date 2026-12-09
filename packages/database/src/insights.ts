import type { InsightSubjectType } from '@degenguard/shared';

import type { PrismaClient } from './generated/prisma/client.js';

export type NewInsight = {
  subjectType: InsightSubjectType;
  subjectId: string;
  model: string;
  promptVersion: string;
  evidenceHash: string;
  origin: 'model' | 'fallback';
  body: object;
  inputTokens: number;
  outputTokens: number;
  isSimulated: boolean;
};

export const saveInsight = (prisma: PrismaClient, insight: NewInsight) =>
  prisma.marketInsight.create({
    data: {
      subjectType: insight.subjectType,
      subjectId: insight.subjectId,
      model: insight.model,
      promptVersion: insight.promptVersion,
      evidenceHash: insight.evidenceHash,
      origin: insight.origin,
      bodyJson: insight.body,
      inputTokens: insight.inputTokens,
      outputTokens: insight.outputTokens,
      isSimulated: insight.isSimulated,
    },
  });

/** The newest stored answer for exactly this evidence and prompt, so an unchanged input asks nobody (FR-AI-02). */
export const findInsight = (
  prisma: PrismaClient,
  key: {
    subjectType: InsightSubjectType;
    subjectId: string;
    evidenceHash: string;
    promptVersion: string;
  },
) =>
  prisma.marketInsight.findFirst({
    where: key,
    orderBy: { createdAt: 'desc' },
  });

/** Input plus output tokens used since `since`, for the global daily budget (FR-AI-06). */
export async function tokensUsedSince(prisma: PrismaClient, since: Date): Promise<number> {
  const sum = await prisma.marketInsight.aggregate({
    where: { createdAt: { gte: since }, origin: 'model' },
    _sum: { inputTokens: true, outputTokens: true },
  });
  return (sum._sum.inputTokens ?? 0) + (sum._sum.outputTokens ?? 0);
}
