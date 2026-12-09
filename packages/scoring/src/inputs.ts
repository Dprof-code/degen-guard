// How a configured table turns an indicator into a sub-indicator.
import { logRamp, pw, type Point } from '@degenguard/indicators';
import type { Observed } from '@degenguard/shared';

import { subIndicator, type Factor, type SubIndicator } from './compose.js';

export const mapped = (
  key: string,
  table: { weight: number; pw: readonly Point[] },
  from: Observed<unknown>[],
  raw: number | null,
): SubIndicator => subIndicator(key, table.weight, from, { raw, sub: pw(raw, table.pw) });

export const ramped = (
  key: string,
  table: { weight: number; logRamp: readonly [number, number] },
  from: Observed<unknown>[],
  raw: number | null,
): SubIndicator =>
  subIndicator(key, table.weight, from, { raw, sub: logRamp(raw, ...table.logRamp) });

export const factor = (
  code: string,
  spec: { name: string; weight: number },
  inputs: SubIndicator[],
): Factor => ({ code, name: spec.name, weight: spec.weight, inputs });
