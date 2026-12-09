// Hand-made values that exercise each component state. Not market data: the kit page
// says so, and nothing outside it imports this file.
import type { ScoreResult } from '@degenguard/validation';

export function sampleScore(
  changes: Partial<ScoreResult> & Pick<ScoreResult, 'kind'>,
): ScoreResult {
  return {
    value: 72,
    status: 'OK',
    label: 'Some caution',
    summary: 'A sample sentence about the score.',
    confidence: { value: 0.9, label: 'high' },
    coverage: 0.9,
    factors: [
      {
        code: 'A',
        name: 'A strong part',
        weight: 60,
        value: 88,
        contribution: 53,
        coverage: 1,
        inputs: [],
      },
      {
        code: 'B',
        name: 'A weak part',
        weight: 20,
        value: 31,
        contribution: 6,
        coverage: 1,
        inputs: [],
      },
      {
        code: 'C',
        name: 'A part with no data',
        weight: 20,
        value: null,
        contribution: null,
        coverage: 0,
        inputs: [],
      },
    ],
    overrides: [],
    flags: [],
    scoringVersion: 'sample',
    asOf: '2026-12-09T12:00:00.000Z',
    ...changes,
  };
}
