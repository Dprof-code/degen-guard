import { describe, expect, it } from 'vitest';

import { AppError } from '../errors.js';
import { ownedOr404, requireAdmin, requireUser } from './session.js';

const request = (role: 'user' | 'admin' | null) =>
  ({ auth: role && { sessionId: 's', user: { id: 'u1', role, displayName: null } } }) as never;

describe('guards', () => {
  it('requireUser needs a session', () => {
    expect(() => requireUser(request(null))).toThrow(AppError);
    expect(requireUser(request('user')).user.id).toBe('u1');
  });

  it('requireAdmin refuses ordinary users with 403', () => {
    expect(() => requireAdmin(request('user'))).toThrow(
      expect.objectContaining({ code: 'ERR_FORBIDDEN' }),
    );
    expect(requireAdmin(request('admin')).user.role).toBe('admin');
  });

  it("ownedOr404 hides other users' rows as not found", () => {
    expect(ownedOr404({ userId: 'u1', n: 1 }, 'u1').n).toBe(1);
    expect(() => ownedOr404({ userId: 'u2' }, 'u1')).toThrow(
      expect.objectContaining({ code: 'ERR_NOT_FOUND' }),
    );
    expect(() => ownedOr404(null, 'u1')).toThrow(
      expect.objectContaining({ code: 'ERR_NOT_FOUND' }),
    );
  });
});
