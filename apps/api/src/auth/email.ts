import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export type Email = { to: string; subject: string; text: string };
export type EmailTransport = (email: Email) => Promise<void>;

/** Resend's HTTP API. The key is sent only to Resend. */
export function resendTransport(options: {
  apiKey: string;
  from: string;
  fetch?: typeof fetch;
}): EmailTransport {
  const send = options.fetch ?? fetch;
  return async ({ to, subject, text }) => {
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${options.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ from: options.from, to: [to], subject, text }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`email provider answered ${String(response.status)}`);
  };
}

/**
 * For local development without a Resend key: the message goes to a git-ignored file,
 * never to the logs, because it carries a sign-in code. Not available in production.
 */
export function outboxTransport(directory: string): EmailTransport {
  return async ({ to, subject, text }) => {
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, 'last-email.txt'),
      `To: ${to}\nSubject: ${subject}\n\n${text}\n`,
    );
  };
}
