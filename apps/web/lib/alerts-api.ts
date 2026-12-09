// Alert, alert event and notification calls to /api/v1/* (TDD §6.8).
import {
  alertEventSchema,
  alertSchema,
  notificationSchema,
  type AlertDefinition,
  type AlertEventView,
  type CreateAlert,
  type NotificationView,
} from '@degenguard/validation';
import { z } from 'zod';

import { call, send } from './http';

export type { AlertDefinition, AlertEventView, NotificationView };

const encode = encodeURIComponent;

export const createAlert = async (
  body: Pick<CreateAlert, 'mint' | 'type' | 'params'> & { positionId?: string },
) => (await call('POST', '/api/v1/alerts', z.object({ alert: alertSchema }), body)).alert;

export const getAlerts = async (mint?: string): Promise<AlertDefinition[]> =>
  (
    await call(
      'GET',
      `/api/v1/alerts${mint ? `?mint=${encode(mint)}` : ''}`,
      z.object({ data: z.array(alertSchema) }),
    )
  ).data;

export const setAlertStatus = async (id: string, status: 'ACTIVE' | 'PAUSED') =>
  (
    await call('PATCH', `/api/v1/alerts/${encode(id)}`, z.object({ alert: alertSchema }), {
      status,
    })
  ).alert;

export const deleteAlert = (id: string) => send('DELETE', `/api/v1/alerts/${encode(id)}`);

const eventPage = z.object({ data: z.array(alertEventSchema), nextCursor: z.string().nullable() });

export const getAlertEvents = (cursor?: string) =>
  call(
    'GET',
    `/api/v1/alerts/events?limit=20${cursor ? `&cursor=${encode(cursor)}` : ''}`,
    eventPage,
  );

export const getAlertEvent = async (id: string): Promise<AlertEventView> =>
  (await call('GET', `/api/v1/alerts/events/${encode(id)}`, z.object({ event: alertEventSchema })))
    .event;

export const acknowledgeEvent = async (id: string): Promise<AlertEventView> =>
  (
    await call(
      'POST',
      `/api/v1/alerts/events/${encode(id)}/ack`,
      z.object({ event: alertEventSchema }),
    )
  ).event;

const notificationList = z.object({
  data: z.array(notificationSchema),
  unread: z.number().int(),
  serverTime: z.string(),
});

export const getNotifications = () => call('GET', '/api/v1/notifications', notificationList);

export const markNotificationsRead = (selection: { ids: string[] } | { all: true }) =>
  call('POST', '/api/v1/notifications/read', z.object({ updated: z.number().int() }), selection);
