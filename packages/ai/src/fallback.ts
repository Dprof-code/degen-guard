import type { AskAnswerBody, InsightBody } from '@degenguard/validation';

import type { EvidencePack } from './evidence.js';

const text = (pack: EvidencePack, key: string): string | null => {
  const value = pack.facts[key];
  return typeof value === 'string' ? value : null;
};
const score = (pack: EvidencePack, kind: 'entry' | 'safety' | 'exitability') => {
  const value = pack.facts[`score.${kind}`];
  return typeof value === 'number' ? String(value) : 'not available';
};

/** Plain words for what can be missing; digits in raw key names would not be in the evidence. */
const MISSING_WORDS: Record<string, string> = {
  'score.entry': 'the Entry score',
  'score.safety': 'the Safety score',
  'score.exitability': 'the Exitability score',
  'market.liquidityUsd': 'liquidity',
  'market.volume24hUsd': 'trading volume',
  'market.poolAgeHours': 'pool age',
  'market.priceUsd': 'price',
  'exit.sizeUsd': 'the sell size',
  'exit.lossPct': 'the sell cost estimate',
  'event.rule': 'the rule that fired',
  'time.sourceObservedAt': 'when the data was observed',
};
const missingWord = (key: string) =>
  MISSING_WORDS[key] ??
  (key.split('.').pop() ?? key)
    .replace(/[0-9]+/g, '')
    .replace(/([A-Z])/g, ' $1')
    .toLowerCase()
    .trim();

function uncertainty(pack: EvidencePack): string {
  const asOf = text(pack, 'time.asOf') ?? text(pack, 'time.sourceObservedAt');
  const parts: string[] = [];
  if (pack.missing.length > 0) {
    parts.push(`Not available right now: ${pack.missing.map(missingWord).join(', ')}.`);
  }
  if (asOf) parts.push(`Based on data from ${asOf}.`);
  return parts.length > 0 ? parts.join(' ') : 'This is based only on the data shown here.';
}

const CHECKS = [
  'Whether the same conditions are still there after the next refresh',
  'Your own position size compared with the liquidity in the pool',
];

/**
 * The plain template used when Claude is unavailable or its answer fails the checks. It is built
 * only from the evidence, so it needs no post-check, and it never gives advice.
 */
export function fallbackInsight(pack: EvidencePack): InsightBody {
  if (pack.subject === 'alert_event') {
    const title = text(pack, 'event.title') ?? 'An alert fired';
    const summary = text(pack, 'event.summary');
    return {
      summary: title,
      whatChanged: summary ? [summary] : [],
      whyItMatters:
        'A condition you asked DegenGuard to watch for changed. Review the evidence on this page.',
      whatToCheck: CHECKS,
      uncertainty: uncertainty(pack),
      evidenceRefs: ['event.title', ...(summary ? ['event.summary'] : [])],
    };
  }
  const refs = ['score.entry', 'score.safety', 'score.exitability'].filter((k) => k in pack.facts);
  return {
    summary: `Entry ${score(pack, 'entry')}, Safety ${score(pack, 'safety')}, Exitability ${score(pack, 'exitability')}.`,
    whatChanged: [],
    whyItMatters:
      'The three scores are separate indicators, not predictions. A weak one is worth a closer look even when the others are strong.',
    whatToCheck: CHECKS,
    uncertainty: uncertainty(pack),
    evidenceRefs: refs.length > 0 ? refs : Object.keys(pack.facts).slice(0, 1),
  };
}

const ADVICE =
  /\b(should i|shall i|recommend|(?:good|smart|wise|bad) (?:buy|idea|investment|entry)|worth (?:it|buying|holding)|(?:buy|sell) now|ape|moon|pump|financial advice)\b/i;

/** Words a question about a token's data would use. A question with none of them is off topic. */
const TOPIC =
  /(liquidity|price|volume|score|safety|entry|exit|sell|sold|pool|holder|flag|risk|position|size|\$\s?\d|token|coin|market|age|old|new|trade|slippage|loss|cost|supply|authority|mint|freeze|dex|momentum|data|stale|fresh|update)/i;

export const isOffTopic = (question: string): boolean => !TOPIC.test(question);

/** True when the question asks what to do rather than what the data shows. */
export const looksLikeAdviceRequest = (question: string): boolean => ADVICE.test(question);

/**
 * The answer to "should I …?": a plain refusal to advise that still states the conditions (FR-AI-04).
 * It is deterministic and makes no model call.
 */
export function adviceRefusal(pack: EvidencePack): AskAnswerBody {
  const base = fallbackInsight(pack);
  return {
    answer: `DegenGuard does not give trading advice, so it cannot tell you what to do. What it can show is the current picture: ${base.summary} ${base.whyItMatters}`,
    evidenceRefs: base.evidenceRefs,
    uncertainty: base.uncertainty,
  };
}

/** The answer to a question that is not about this token's data. No model call (FR-AI-07). */
export function offTopicRefusal(pack: EvidencePack): AskAnswerBody {
  const base = fallbackInsight(pack);
  return {
    answer: `This assistant only answers questions about this token's data, such as its liquidity, price, scores and risks. Here is the current picture: ${base.summary}`,
    evidenceRefs: base.evidenceRefs,
    uncertainty: base.uncertainty,
  };
}

/** Used when the model's answer fails the checks twice: the plain picture, said as such. */
export function askFallback(pack: EvidencePack): AskAnswerBody {
  const base = fallbackInsight(pack);
  return {
    answer: `A checked answer to that question could not be written. Here is the current picture instead: ${base.summary}`,
    evidenceRefs: base.evidenceRefs,
    uncertainty: base.uncertainty,
  };
}
