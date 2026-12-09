import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { THEME_KEY, THEME_SCRIPT } from './theme';

const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const names = (block: string) => [...block.matchAll(/(--color-[a-z-]+):/g)].map((m) => m[1]);

describe('light theme', () => {
  const dark = css.slice(css.indexOf('@theme'), css.indexOf('html {'));
  const light = css.slice(css.indexOf(":root[data-theme='light']"));

  it('overrides every colour token of the dark theme', () => {
    const missing = names(dark).filter((name) => !names(light).includes(name));
    expect(missing).toEqual([]);
  });

  it('sets the saved choice before first paint, from the same storage key', () => {
    expect(THEME_SCRIPT).toContain(THEME_KEY);
    expect(THEME_SCRIPT).toContain('document.documentElement.dataset.theme');
  });
});
