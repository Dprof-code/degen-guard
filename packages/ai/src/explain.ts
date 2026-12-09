import { AI } from '@degenguard/shared';
import { insightBodySchema, type InsightBody } from '@degenguard/validation';

import {
  dayKey,
  guard,
  AiUnavailableError,
  type Actor,
  type BudgetStore,
  type Limits,
} from './budget.js';
import { AiProviderError, type ClaudeClient } from './client.js';
import { evidenceHash, type EvidencePack } from './evidence.js';
import { fallbackInsight } from './fallback.js';
import { checkAnswer } from './postcheck.js';
import { EXPLAIN_PROMPT_VERSION, SYSTEM_PROMPT, userMessage } from './prompt.js';

export type ExplainDeps = {
  client: ClaudeClient;
  budget: BudgetStore;
  limits: Limits;
  now: () => Date;
};

export type Explained = {
  body: InsightBody;
  /** `fallback` when Claude's answer failed the checks twice. */
  origin: 'model' | 'fallback';
  /** The model that answered, or `template` for the fallback. */
  model: string;
  promptVersion: string;
  evidenceHash: string;
  inputTokens: number;
  outputTokens: number;
};

/** Pulls the JSON object out of a reply, which may wrap it in a code fence. */
function parseBody(text: string): InsightBody | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = insightBodySchema.safeParse(JSON.parse(text.slice(start, end + 1)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Asks Claude to explain the evidence, checks the answer, retries once with the problems named,
 * then falls back to a deterministic template (FR-AI-03). Throws `AiQuotaError` over budget and
 * `AiUnavailableError` when AI is off or the provider fails; the caller shows "Explanation
 * unavailable" and never blocks alert delivery on it (FR-AI-05).
 */
export async function explain(
  deps: ExplainDeps,
  pack: EvidencePack,
  actor: Actor,
): Promise<Explained> {
  const now = deps.now();
  await guard(deps.budget, deps.limits, actor, now);

  const hash = evidenceHash(pack);
  let inputTokens = 0;
  let outputTokens = 0;
  let problems: string[] | undefined;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let completion;
    try {
      completion = await deps.client.complete({
        model: AI.models.explain,
        system: SYSTEM_PROMPT,
        user: userMessage(pack, problems),
        maxTokens: AI.maxOutputTokens,
        timeoutMs: AI.timeoutMs,
      });
    } catch (error) {
      if (error instanceof AiProviderError) throw new AiUnavailableError(error.message);
      throw error;
    }
    inputTokens += completion.inputTokens;
    outputTokens += completion.outputTokens;
    await deps.budget.addTokens(dayKey(now), completion.inputTokens + completion.outputTokens);

    const body = parseBody(completion.text);
    if (!body) {
      problems = ['Reply with a single JSON object in the exact shape given.'];
      continue;
    }
    const checked = checkAnswer(body, pack);
    if (checked.ok) {
      return {
        body,
        origin: 'model',
        model: AI.models.explain,
        promptVersion: EXPLAIN_PROMPT_VERSION,
        evidenceHash: hash,
        inputTokens,
        outputTokens,
      };
    }
    problems = checked.problems;
  }

  return {
    body: fallbackInsight(pack),
    origin: 'fallback',
    model: 'template',
    promptVersion: EXPLAIN_PROMPT_VERSION,
    evidenceHash: hash,
    inputTokens,
    outputTokens,
  };
}
