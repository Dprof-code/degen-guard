// One plain sentence per score, built from fixed phrases (SCORING §8). No model is involved.
import type { ScoreResult } from '@degenguard/validation';

/** [when the factor scores well, when it scores badly] */
const PHRASES: Record<string, [good: string, bad: string]> = {
  E1: ['the price is rising steadily', 'price momentum is weak or overstretched'],
  E2: ['trading and buying activity are strong', 'trading and buying activity are weak'],
  E3: ['the pool holds healthy liquidity', 'liquidity is thin or shrinking'],
  E4: ['the recent price pattern is holding up', 'the recent price pattern is weak'],
  E5: ['holder numbers and buyers are growing', 'holder interest is flat or falling'],
  E6: ['price swings are contained', 'price swings are sharp'],
  S1: ['no risky token controls were found', 'someone still holds risky controls over the token'],
  S2: ['ownership is well spread', 'ownership is concentrated in few wallets'],
  S3: ['liquidity looks solid', 'liquidity is thin or falling'],
  S4: ['selling is not unusual', 'selling pressure is high'],
  S5: ['the pool is well established', 'the pool is young or limited'],
  X1: ['selling this amount would cost little', 'selling this amount would cost a lot'],
  X2: ['recent trading can absorb this amount', 'this amount is large for recent trading'],
  X3: ['liquidity is holding up', 'liquidity has been falling'],
};

const GOOD_FROM = 65;
const BAD_BELOW = 45;

const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

/** Whether the token-controls factor can be described as clean. */
function controlsPhrase(flags: string[], good: string): string | null {
  if (flags.includes('AUTHORITY_UNVERIFIED')) return null;
  return flags.includes('ISSUER_CONTROLS')
    ? 'the issuer keeps controls that are normal for a regulated stablecoin'
    : good;
}

export function summarize(score: ScoreResult): string {
  // A cap is the most important thing to know about the number.
  const override = score.overrides[0];
  if (override) return override.reason;
  if (score.value === null) {
    return score.kind === 'exitability'
      ? 'We cannot estimate what selling would cost right now.'
      : 'There is not enough data to score this yet.';
  }

  const scored = score.factors.flatMap((f) => {
    const phrases = PHRASES[f.code];
    if (f.value === null || !phrases) return [];
    const good = f.code === 'S1' ? controlsPhrase(score.flags, phrases[0]) : phrases[0];
    return [{ value: f.value, weight: f.weight, good, bad: phrases[1] }];
  });
  const [best] = [...scored].sort((a, b) => b.value - a.value || b.weight - a.weight);
  const [worst] = [...scored].sort((a, b) => a.value - b.value || b.weight - a.weight);
  const good = best && best.value >= GOOD_FROM ? best.good : null;
  const bad = worst && worst.value < BAD_BELOW ? worst.bad : null;

  if (good !== null && bad !== null) return sentence(`${good}, but ${bad}`);
  return sentence(good ?? bad ?? 'nothing stands out strongly either way');
}
