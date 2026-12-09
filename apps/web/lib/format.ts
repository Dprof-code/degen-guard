// Display formatting only. Stored money stays a string everywhere else.
const money = (value: number, options: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', ...options }).format(value);

/** "$1.3M", "$4,700", "$0.00001234", or a dash when unknown. */
export function formatUsd(value: string | number | null): string {
  if (value === null) return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  if (Math.abs(number) >= 100_000) {
    return money(number, { notation: 'compact', maximumFractionDigits: 1 });
  }
  if (Math.abs(number) >= 1_000) return money(number, { maximumFractionDigits: 0 });
  if (Math.abs(number) >= 1) {
    // Whole amounts, such as a chosen $500, need no cents.
    return money(number, { minimumFractionDigits: Number.isInteger(number) ? 0 : 2 });
  }
  return money(number, { maximumSignificantDigits: 4 });
}

export function formatPercent(value: number | null, digits = 1): string {
  return value === null ? '—' : `${value.toFixed(digits)}%`;
}

export const shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/** "just now", "4 min ago", "2 h ago", "3 days ago". */
export function relativeTime(iso: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${String(minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${String(hours)} h ago`;
  return `${String(Math.round(hours / 24))} days ago`;
}

/** "4 h", "2 days", "3 months", or a dash when the age is unknown. */
export function formatAge(hours: number | null): string {
  if (hours === null) return '—';
  if (hours < 1) return 'under 1 h';
  if (hours < 48) return `${String(Math.floor(hours))} h`;
  const days = Math.floor(hours / 24);
  if (days < 90) return `${String(days)} days`;
  return `${String(Math.floor(days / 30))} months`;
}
