import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { GLOSSARY } from '@/lib/glossary';
import { LEGAL } from '@/lib/legal';

import GlossaryPage from './page';

describe('glossary links', () => {
  it('has an anchor for every term, so each Term tooltip link resolves', () => {
    const html = renderToStaticMarkup(<GlossaryPage />);
    for (const id of Object.keys(GLOSSARY)) expect(html).toContain(`id="${id}"`);
  });
});

describe('legal copy', () => {
  it('has the three pages the footer links to and avoids banned promises', () => {
    expect(Object.keys(LEGAL).sort()).toEqual(['disclaimer', 'privacy', 'terms']);
    const text = JSON.stringify(LEGAL).toLowerCase();
    for (const word of ['guaranteed', '100%', 'sell now', 'rug pull'])
      expect(text).not.toContain(word);
  });
});
