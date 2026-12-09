import * as shared from '@degenguard/shared';
import { describe, expect, it } from 'vitest';

import { $Enums } from './generated/prisma/client.js';

describe('Prisma enums', () => {
  it.each([
    'DataSource',
    'Provider',
    'AuthorityStatus',
    'DexType',
    'TokenProgram',
    'ExitMethod',
    'ScoreKind',
    'ScoreStatus',
    'ThesisState',
    'UserRole',
    'AlertType',
    'AlertStatus',
    'AlertMode',
    'IdentityProvider',
    'Severity',
  ] as const)('%s matches packages/shared', (name) => {
    expect(Object.values($Enums[name])).toEqual([...shared[name]]);
  });
});
