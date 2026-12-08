import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { readResponse } from './read-response.js';

const schema = z.object({
  data: z.array(
    z.object({ address: z.string(), reserve: z.string().nullable(), fdv: z.string().nullable() }),
  ),
  candles: z.array(z.tuple([z.number(), z.number()])),
});

const row = (address: string) => ({ address, reserve: '10', fdv: '20' });

describe('readResponse', () => {
  it('passes a good response and ignores extra fields', () => {
    const result = readResponse(schema, { data: [row('a')], candles: [[1, 2]], extra: true });

    expect(result).toMatchObject({ ok: true, problems: [] });
  });

  it('turns a removed or mistyped field into missing, not zero', () => {
    const body = { data: [{ address: 'a', reserve: 12_345 }], candles: [] };

    const result = readResponse(schema, body);

    expect(result).toEqual({
      ok: true,
      data: { data: [{ address: 'a', reserve: null, fdv: null }], candles: [] },
      problems: ['data.0.reserve: invalid_type', 'data.0.fdv: invalid_type'],
    });
    expect(body.data[0]).toEqual({ address: 'a', reserve: 12_345 });
  });

  it('drops only the rows that cannot be identified', () => {
    const body = {
      data: [row('a'), { reserve: '1', fdv: '2' }, row('c')],
      candles: [
        [1, 2],
        [3, 'x'],
        [5, 6],
      ],
    };

    const result = readResponse(schema, body);

    expect(result).toMatchObject({
      ok: true,
      data: {
        data: [{ address: 'a' }, { address: 'c' }],
        candles: [
          [1, 2],
          [5, 6],
        ],
      },
    });
  });

  it.each([null, 'nope', {}, { data: 5, candles: [] }])('gives up on %j', (body) => {
    expect(readResponse(schema, body)).toMatchObject({ ok: false });
  });

  it('never puts response values in the problem list', () => {
    const result = readResponse(schema, { data: [{ address: 987654321 }], candles: [] });

    expect(JSON.stringify(result.problems)).not.toContain('987654321');
  });
});
