// docs/ACCEPTANCE_MATRIX.md names the test that proves each acceptance criterion.
// This fails when one of those tests is renamed or deleted, so the table stays true.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

const rows = readFileSync(root('docs/ACCEPTANCE_MATRIX.md'), 'utf8')
  .split(/\r?\n/)
  .filter((line) => /^\| (§17|SCORING)/.test(line))
  .map((line) => line.split('|').map((cell) => cell.trim()))
  .map(([, ref, file, title]) => ({ ref: ref ?? '', file: file ?? '', title: title ?? '' }));

describe('acceptance matrix', () => {
  it('covers every MONITORING §17 test, 1 to 10', () => {
    const covered = new Set(rows.map((row) => row.ref));
    for (let n = 1; n <= 10; n += 1) expect(covered.has(`§17.${String(n)}`)).toBe(true);
  });

  it.each(rows)('$ref: "$title" exists in $file', ({ file, title }) => {
    expect(existsSync(root(file))).toBe(true);
    expect(readFileSync(root(file), 'utf8')).toContain(title);
  });
});
