import type { AskAnswerBody, InsightBody } from '@degenguard/validation';

import type { EvidencePack } from './evidence.js';

/** Words the product never uses (CLAUDE.md invariant 6), in any answer. */
const BANNED: { pattern: RegExp; label: string }[] = [
  { pattern: /\bbuy(?:ing)?\b/i, label: 'a trading instruction' },
  { pattern: /\bsell now\b/i, label: 'a trading instruction' },
  { pattern: /\byou should\b/i, label: 'advice' },
  { pattern: /\bguarantee/i, label: 'certainty' },
  { pattern: /\bsafe(?:ly)?\b/i, label: 'a claim of safety' },
  { pattern: /\b100\s?%/, label: 'certainty' },
  { pattern: /\brug[\s-]?pull/i, label: 'an accusation' },
  { pattern: /\breal[\s-]?time\b/i, label: 'a real-time claim' },
  { pattern: /\bwill (?:go|moon|pump|dump|rise|fall|recover)\b/i, label: 'a prediction' },
];

const NUMBER = /(\d[\d,]*(?:\.\d+)?)(\s?[kKmMbB]\b)?/g;
const SCALE: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };

export type Found = { value: number; decimals: number };

/** Every number in a text: "$182,400" is 182400, "$1.5M" is 1500000, "4.8%" is 4.8. */
export function numbersIn(text: string): Found[] {
  const found: Found[] = [];
  for (const match of text.matchAll(NUMBER)) {
    const raw = (match[1] ?? '').replace(/,/g, '');
    const suffix = (match[2] ?? '').trim().toLowerCase();
    const base = Number(raw);
    if (!Number.isFinite(base)) continue;
    const decimals = raw.includes('.') ? (raw.split('.')[1]?.length ?? 0) : 0;
    const scale = SCALE[suffix] ?? 1;
    found.push({
      value: base * scale,
      decimals: scale === 1 ? decimals : Math.max(0, decimals - 3),
    });
  }
  return found;
}

/** Numbers the evidence holds, including those inside its text values such as timestamps. */
export function evidenceNumbers(pack: EvidencePack): number[] {
  const values: number[] = [];
  for (const value of Object.values(pack.facts)) {
    if (typeof value === 'number') values.push(value, Math.abs(value));
    else if (typeof value === 'string') values.push(...numbersIn(value).map((n) => n.value));
  }
  return values;
}

/** A number matches when it equals an evidence number once rounded the way the answer rounded it. */
function matches(found: Found, evidence: number[]): boolean {
  const rounding = 0.5 * 10 ** -found.decimals + 1e-9;
  return evidence.some(
    (e) =>
      Math.abs(found.value - e) <= rounding || Math.abs(found.value - e) <= Math.abs(e) * 0.005,
  );
}

export type CheckResult = { ok: true } | { ok: false; problems: string[] };

const textOf = (body: InsightBody | AskAnswerBody): string[] =>
  'answer' in body
    ? [body.answer, body.uncertainty]
    : [body.summary, ...body.whatChanged, body.whyItMatters, ...body.whatToCheck, body.uncertainty];

/**
 * Rejects an answer with a number that is not in the evidence (FR-AI-03), words the product
 * never uses (FR-AI-04), or a cited key that does not exist.
 */
export function checkAnswer(
  body: InsightBody | AskAnswerBody,
  pack: EvidencePack,
  /** The user's question: a number they typed, such as "$2,000", may be repeated back. */
  asked?: string,
): CheckResult {
  const problems: string[] = [];
  const evidence = [...evidenceNumbers(pack), ...numbersIn(asked ?? '').map((n) => n.value)];
  const texts = textOf(body);

  const unknown = new Set<string>();
  for (const text of texts) {
    for (const found of numbersIn(text)) {
      if (!matches(found, evidence)) unknown.add(String(found.value));
    }
  }
  for (const value of unknown) problems.push(`The number ${value} is not in the evidence.`);

  for (const text of texts) {
    for (const { pattern, label } of BANNED) {
      const hit = pattern.exec(text);
      if (hit) problems.push(`"${hit[0]}" is ${label}; describe conditions instead.`);
    }
  }

  if (body.evidenceRefs.length === 0) problems.push('Cite at least one evidence key.');
  for (const ref of body.evidenceRefs) {
    if (!(ref in pack.facts)) problems.push(`The evidence key ${ref} does not exist.`);
  }
  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}
