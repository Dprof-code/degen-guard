// Tokens this browser has checked. Stored on the device only; nothing is sent anywhere.
export type RecentToken = { mint: string; symbol: string | null; checkedAt: string };

const KEY = 'dg_recent_tokens';
const MAX = 6;

export function readRecent(): RecentToken[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item): item is RecentToken =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as RecentToken).mint === 'string' &&
        typeof (item as RecentToken).checkedAt === 'string',
    );
  } catch {
    return [];
  }
}

export function rememberToken(token: { mint: string; symbol: string | null }, now: Date) {
  const rest = readRecent().filter((item) => item.mint !== token.mint);
  const next = [{ ...token, checkedAt: now.toISOString() }, ...rest].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage can be full or blocked; the list is a convenience only.
  }
}
