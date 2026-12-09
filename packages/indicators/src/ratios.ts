// A missing input, or a denominator of zero or less, gives null and never 0 (SCORING §4.1).

export function ratio(value: number | null, base: number | null): number | null {
  if (value === null || base === null || !(base > 0)) return null;
  const result = value / base;
  return Number.isFinite(result) ? result : null;
}

/** `part / (part + rest)`: buy share is share(buy, sell), sell share is share(sell, buy). */
export function share(part: number | null, rest: number | null): number | null {
  if (part === null || rest === null) return null;
  return ratio(part, part + rest);
}

/** The last hour against the average hour of the last day: volume or sellers. */
export function acceleration(lastHour: number | null, lastDay: number | null): number | null {
  return ratio(lastHour, lastDay === null ? null : lastDay / 24);
}
