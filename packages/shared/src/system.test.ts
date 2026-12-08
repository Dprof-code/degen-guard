import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { ERROR_STATUS, heartbeatAgeSeconds, QueueName } from './index.js';

const doc = (name: string) =>
  readFileSync(new URL(`../../../docs/${name}`, import.meta.url), 'utf8');

function section(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  if (start === -1 || end === -1) throw new Error(`section not found: ${from}`);
  return text.slice(start, end);
}

describe('system constants match the docs', () => {
  it('QueueName matches the MONITORING §6 table', () => {
    const table = section(doc('MONITORING_ENGINE.md'), '## 6. Queues and jobs', 'Failed jobs');
    const names = [...table.matchAll(/^\| `([a-z-]+)` \|/gm)].map((match) => match[1]);

    expect([...QueueName]).toEqual(names);
  });

  it('error codes and statuses match the TDD §6.3 catalogue', () => {
    const table = section(doc('DegenGuard_TDD_v1_0.md'), '## 6.3 Global Error', '## 6.4');
    const rows = [...table.matchAll(/^\| (ERR_[A-Z_]+) \| (\d{3}) \|/gm)];

    expect(ERROR_STATUS).toEqual(Object.fromEntries(rows.map((row) => [row[1], Number(row[2])])));
  });
});

describe('heartbeatAgeSeconds', () => {
  const now = new Date('2026-12-08T12:00:30Z');

  it('measures the age of a stored timestamp', () => {
    expect(heartbeatAgeSeconds('2026-12-08T12:00:18Z', now)).toBe(12);
  });

  it('reports a missing or unreadable heartbeat as unknown, not zero', () => {
    expect(heartbeatAgeSeconds(null, now)).toBeNull();
    expect(heartbeatAgeSeconds('garbage', now)).toBeNull();
  });
});
