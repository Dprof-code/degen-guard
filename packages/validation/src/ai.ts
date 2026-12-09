import { AiSubject, AI } from '@degenguard/shared';
import { z } from 'zod';

// TDD §6.10. Text fields are bounded so a runaway model answer cannot fill a page.
const line = z.string().trim().min(1).max(400);

/** What Claude must return, and what we store in `market_insights.body_json`. */
export const insightBodySchema = z.object({
  summary: line,
  whatChanged: z.array(line).max(5),
  whyItMatters: line,
  whatToCheck: z.array(line).max(5),
  uncertainty: line,
  evidenceRefs: z.array(z.string().min(1).max(80)).max(30),
});
export type InsightBody = z.output<typeof insightBodySchema>;

export const insightSchema = insightBodySchema.extend({
  model: z.string(),
  promptVersion: z.string(),
  createdAt: z.iso.datetime(),
});
export type Insight = z.output<typeof insightSchema>;

export const explainRequestSchema = z.object({
  subject: z.enum(AiSubject),
  /** A mint for a token, an event id for an alert event. */
  id: z.string().min(1).max(100),
  scoreKind: z.enum(['entry', 'safety', 'exitability']).optional(),
});
export type ExplainRequest = z.output<typeof explainRequestSchema>;

export const explainResponseSchema = z.object({ insight: insightSchema, cached: z.boolean() });

export const askRequestSchema = z.object({
  mint: z.string(),
  question: z.string().trim().min(1).max(AI.questionMaxChars),
});

export const askAnswerBodySchema = z.object({
  answer: z.string().trim().min(1).max(900),
  evidenceRefs: z.array(z.string().min(1).max(80)).max(30),
  uncertainty: line,
});
export type AskAnswerBody = z.output<typeof askAnswerBodySchema>;

export const askResponseSchema = askAnswerBodySchema.extend({ model: z.string() });
export const explainAlertJobSchema = z.object({ alertEventId: z.uuid() });
