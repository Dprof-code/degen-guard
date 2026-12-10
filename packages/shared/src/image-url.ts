const MAX_LENGTH = 500;

/**
 * A token picture address we are willing to show. Providers pass on whatever the token's
 * launcher supplied, so anything that is not a plain https address (and the placeholder
 * text in recorded fixtures) becomes "no picture" and the page draws initials instead.
 */
export function safeImageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null;
  return url.href;
}
