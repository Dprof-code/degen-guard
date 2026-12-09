import { AI } from '@degenguard/shared';
import { askAnswerBodySchema, type AskAnswerBody } from '@degenguard/validation';

import { AiUnavailableError, dayKey, guard, type Actor } from './budget.js';
import { AiProviderError } from './client.js';
import { evidenceHash, type EvidencePack } from './evidence.js';
import type { ExplainDeps } from './explain.js';
import {
  adviceRefusal,
  askFallback,
  isOffTopic,
  looksLikeAdviceRequest,
  offTopicRefusal,
} from './fallback.js';
import { checkAnswer } from './postcheck.js';
import { ASK_PROMPT_VERSION, ASK_SYSTEM_PROMPT, askMessage } from './prompt.js';

export type Asked = {
  body: AskAnswerBody;
  /** `refusal` for off-topic and advice questions (no model call); `fallback` after two rejected answers. */
  origin: 'model' | 'refusal' | 'fallback';
  model: string;
  promptVersion: string;
  evidenceHash: string;
  inputTokens: number;
  outputTokens: number;
};

function parseBody(text: string): AskAnswerBody | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = askAnswerBodySchema.safeParse(JSON.parse(text.slice(start, end + 1)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Answers one question about one token from its evidence (FR-AI-07). Off-topic questions and
 * requests for advice get a fixed refusal with no model call and no budget spent. Anything else
 * goes to the analyst model, is checked like an explanation, retried once, then replaced by the
 * plain picture. Throws `AiQuotaError` and `AiUnavailableError` like `explain`.
 */
export async function ask(
  deps: ExplainDeps,
  pack: EvidencePack,
  question: string,
  actor: Actor,
): Promise<Asked> {
  const hash = evidenceHash(pack);
  const fixed = (body: AskAnswerBody): Asked => ({
    body,
    origin: 'refusal',
    model: 'template',
    promptVersion: ASK_PROMPT_VERSION,
    evidenceHash: hash,
    inputTokens: 0,
    outputTokens: 0,
  });
  if (looksLikeAdviceRequest(question)) return fixed(adviceRefusal(pack));
  if (isOffTopic(question)) return fixed(offTopicRefusal(pack));

  const now = deps.now();
  await guard(deps.budget, deps.limits, actor, now);

  let inputTokens = 0;
  let outputTokens = 0;
  let problems: string[] | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let completion;
    try {
      completion = await deps.client.complete({
        model: AI.models.ask,
        system: ASK_SYSTEM_PROMPT,
        user: askMessage(pack, question, problems),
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
    const checked = checkAnswer(body, pack, question);
    if (checked.ok) {
      return {
        body,
        origin: 'model',
        model: AI.models.ask,
        promptVersion: ASK_PROMPT_VERSION,
        evidenceHash: hash,
        inputTokens,
        outputTokens,
      };
    }
    problems = checked.problems;
  }
  return {
    body: askFallback(pack),
    origin: 'fallback',
    model: 'template',
    promptVersion: ASK_PROMPT_VERSION,
    evidenceHash: hash,
    inputTokens,
    outputTokens,
  };
}
