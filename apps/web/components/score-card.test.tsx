import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { sampleScore } from '@/app/dev/kit/sample';
import { ScoreCard } from './score-card';
import { capOf } from './score-gauge';

const reason = 'Safety capped at 24 because of a risk.';
const capped = sampleScore({
  kind: 'safety',
  value: 24,
  label: 'Very high risk',
  summary: reason,
  overrides: [{ code: 'OV-1', from: 88, to: 24, reason }],
});

describe('ScoreCard', () => {
  it('shows number, label, confidence, version and time', () => {
    const html = renderToStaticMarkup(<ScoreCard score={sampleScore({ kind: 'entry' })} />);

    expect(html).toContain('>72<');
    expect(html).toContain('Some caution');
    expect(html).toContain('high');
    expect(html).toContain('dateTime="2026-12-09T12:00:00.000Z"');
    expect(html).not.toContain('data-testid="cap"');
  });

  it('blocks off the scale above a cap and gives the reason once', () => {
    const html = renderToStaticMarkup(<ScoreCard score={capped} />);

    expect(html).toContain('data-testid="cap"');
    expect(html).toContain('capped at 24"');
    expect(html.split(reason)).toHaveLength(2);
  });

  it('shows a missing score as a dash, never as zero', () => {
    const html = renderToStaticMarkup(
      <ScoreCard score={sampleScore({ kind: 'exitability', value: null, label: 'No estimate' })} />,
    );

    expect(html).toContain('>–<');
    expect(html).not.toContain('aria-valuenow');
  });

  it('takes the lowest cap when several apply', () => {
    expect(
      capOf([
        { code: 'OV-1', from: 90, to: 44, reason },
        { code: 'OV-5', from: 44, to: 24, reason },
      ]),
    ).toBe(24);
    expect(capOf([])).toBeNull();
  });
});
