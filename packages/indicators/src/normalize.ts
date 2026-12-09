/** A breakpoint: input value, score. Tables are sorted by input. */
export type Point = readonly [x: number, y: number];

const clamp = (score: number) => Math.min(100, Math.max(0, score));

/** Decimal strings become numbers only here, on the way into a 0–100 score or a ratio. */
export function toNumber(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Piecewise-linear through the breakpoints; flat outside their range (SCORING §3). */
export function pw(x: number | null, points: readonly Point[]): number | null {
  const [first, ...rest] = points;
  if (!first) throw new RangeError('pw needs at least one breakpoint');
  if (x === null || !Number.isFinite(x)) return null;
  if (x <= first[0]) return clamp(first[1]);

  let [x0, y0] = first;
  for (const [x1, y1] of rest) {
    if (x <= x1) return clamp(y0 + ((x - x0) / (x1 - x0)) * (y1 - y0));
    [x0, y0] = [x1, y1];
  }
  return clamp(y0);
}

/** 0 at `a` and below, 100 at `b` and above, linear in the logarithm between (SCORING §3). */
export function logRamp(x: number | null, a: number, b: number): number | null {
  if (x === null || !Number.isFinite(x)) return null;
  if (x <= 0) return 0;
  return pw(Math.log10(x), [
    [Math.log10(a), 0],
    [Math.log10(b), 100],
  ]);
}
