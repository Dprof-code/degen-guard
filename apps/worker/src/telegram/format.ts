// The text of Telegram alert messages (MONITORING §11.3). Sent as HTML, so every piece of
// text that came from data is escaped.
import type { Severity } from '@degenguard/shared';

export type MessageEvent = {
  severity: Severity;
  title: string;
  plainSummary: string;
  suggestedAction: string;
  sourceObservedAt: Date | null;
  detectedAt: Date;
  isSimulated: boolean;
  mint: string;
};

const MARKERS: Record<Severity, string> = {
  critical: '🔴',
  high: '🟠',
  warning: '🟡',
  info: 'ℹ️',
};
const WORDS: Record<Severity, string> = {
  critical: 'CRITICAL',
  high: 'HIGH',
  warning: 'WARNING',
  info: 'NOTE',
};

export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const clock = (date: Date) => date.toISOString().slice(11, 16);
const clockSeconds = (date: Date) => date.toISOString().slice(11, 19);
const simulated = (isSimulated: boolean) => (isSimulated ? '[SIMULATION] ' : '');
const analysisLink = (appUrl: string, mint: string) =>
  `<a href="${escapeHtml(`${appUrl}/t/${mint}`)}">Open analysis</a>`;

/** A new alert event. */
export function alertText(event: MessageEvent, appUrl: string): string {
  const observed = event.sourceObservedAt ? `observed ${clock(event.sourceObservedAt)} UTC · ` : '';
  return [
    `${simulated(event.isSimulated)}${MARKERS[event.severity]} <b>${WORDS[event.severity]}</b> · ${escapeHtml(event.title)}`,
    escapeHtml(event.plainSummary),
    '',
    `What you can do: ${escapeHtml(event.suggestedAction)} DegenGuard never trades for you.`,
    `Data: ${observed}detected ${clockSeconds(event.detectedAt)} UTC`,
    analysisLink(appUrl, event.mint),
  ].join('\n');
}

/** Sent when an alert already delivered at high or critical severity no longer holds. */
export function resolvedText(event: MessageEvent, appUrl: string, now: Date): string {
  return [
    `${simulated(event.isSimulated)}🟢 <b>UPDATE</b> · ${escapeHtml(event.title)}`,
    `The condition behind this alert no longer holds (checked ${clock(now)} UTC).`,
    analysisLink(appUrl, event.mint),
  ].join('\n');
}

/** One message standing in for the alerts held back by the throttle. */
export function digestText(count: number, appUrl: string): string {
  const link = `<a href="${escapeHtml(`${appUrl}/alerts`)}">open DegenGuard</a>`;
  return `${String(count)} more alert${count === 1 ? '' : 's'} — ${link}`;
}
