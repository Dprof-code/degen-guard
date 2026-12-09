// Admin calls to /api/v1/admin/* (TDD §6).
import {
  adminStatusResponseSchema,
  deadLettersResponseSchema,
  settingSchema,
  settingsResponseSchema,
} from '@degenguard/validation';

import { call, send } from './http';

export const getAdminStatus = () => call('GET', '/api/v1/admin/status', adminStatusResponseSchema);

export const getSettings = async () =>
  (await call('GET', '/api/v1/admin/settings', settingsResponseSchema)).settings;

export const changeSetting = (key: string, value: string, reason: string) =>
  call('PATCH', `/api/v1/admin/settings/${encodeURIComponent(key)}`, settingSchema, {
    value,
    reason,
  });

export const getDeadLetters = async () =>
  (await call('GET', '/api/v1/admin/dead-letters', deadLettersResponseSchema)).deadLetters;

export const retryDeadLetter = (id: string) =>
  send('POST', `/api/v1/admin/dead-letters/${encodeURIComponent(id)}/retry`, {});

export const discardDeadLetter = (id: string) =>
  send('POST', `/api/v1/admin/dead-letters/${encodeURIComponent(id)}/discard`, {});
