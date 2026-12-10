import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { MenuIcon } from './menu-icon';
import { SideLink } from './nav-link';

describe('MenuIcon', () => {
  it('draws three bars and reports closed or open for the stylesheet', () => {
    const closed = renderToStaticMarkup(<MenuIcon open={false} />);
    const open = renderToStaticMarkup(<MenuIcon open />);
    expect(closed.match(/class="menu-bar menu-bar-\d"/g)).toHaveLength(3);
    expect(closed).toContain('data-open="false"');
    expect(open).toContain('data-open="true"');
  });

  it('is decorative, so the button around it carries the name', () => {
    expect(renderToStaticMarkup(<MenuIcon open={false} />)).toContain('aria-hidden="true"');
  });
});

describe('SideLink in the full-screen menu', () => {
  const item = { href: '/alerts', label: 'Alerts', icon: 'bell' } as const;

  it('uses larger rows only when asked', () => {
    const small = renderToStaticMarkup(<SideLink item={item} active={false} />);
    const large = renderToStaticMarkup(<SideLink item={item} active={false} large />);
    expect(small).toContain('min-h-10');
    expect(large).toContain('min-h-14');
    expect(large).not.toContain('min-h-10');
  });
});
