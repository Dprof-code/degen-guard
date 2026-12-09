// Changes over our own history (liquidity snapshots, holder counts). Times are ISO strings.

export type Sample = { at: string; value: number | null };

const known = (samples: readonly Sample[] | null) =>
  (samples ?? [])
    .flatMap(({ at, value }) => (value === null ? [] : [{ at: Date.parse(at), value }]))
    .sort((a, b) => a.at - b.at);

/**
 * Percent change of `current` against the value one window ago: the latest sample at or
 * before that moment, but no more than another window older. Otherwise there is no
 * history to compare with, and the answer is null.
 */
export function changePct(
  history: readonly Sample[] | null,
  current: number | null,
  asOf: string,
  windowMs: number,
): number | null {
  const start = Date.parse(asOf) - windowMs;
  const past = known(history).findLast((s) => s.at <= start && s.at >= start - windowMs);
  if (current === null || !past || !(past.value > 0)) return null;
  return ((current - past.value) / past.value) * 100;
}

/**
 * Largest fall from an earlier peak within the window, in percent. Null unless the samples
 * span `minSpanMs`: a few seconds of history say nothing about stability.
 */
export function maxDrawdownPct(
  samples: readonly Sample[] | null,
  asOf: string,
  options: { windowMs: number; minSpanMs: number },
): number | null {
  const end = Date.parse(asOf);
  const window = known(samples).filter((s) => s.at <= end && s.at >= end - options.windowMs);
  const first = window[0];
  const last = window.at(-1);
  if (!first || !last || last.at - first.at < options.minSpanMs) return null;

  let peak = 0;
  let worst: number | null = null;
  for (const { value } of window) {
    peak = Math.max(peak, value);
    if (peak > 0) worst = Math.max(worst ?? 0, ((peak - value) / peak) * 100);
  }
  return worst;
}
