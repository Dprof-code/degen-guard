import type { LatencyWindow, SettingRow } from '@degenguard/database';
import type { DeadLetter } from '@degenguard/validation';

/** What the admin routes need from the database. */
export type AdminStore = {
  settings: () => Promise<SettingRow[]>;
  updateSetting: (input: {
    key: string;
    value: string;
    reason: string;
    actorId: string;
  }) => Promise<
    | { ok: true; row: SettingRow }
    | { ok: false; reason: 'unknown_key' }
    | { ok: false; reason: 'invalid'; message: string }
  >;
  usageToday: (
    now: Date,
  ) => Promise<
    { provider: string; calls: number; credits: number; errors: number; rateLimited: number }[]
  >;
  latency: (now: Date, windowMs: number) => Promise<LatencyWindow>;
  lastRefresh: () => Promise<Record<1 | 2 | 3, Date | null>>;
  audit: (event: {
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    payload: object;
  }) => Promise<void>;
};

/** Failed jobs that ran out of attempts, per MONITORING §6. */
export type DeadLetters = {
  depths: () => Promise<
    {
      name: DeadLetter['queue'];
      waiting: number;
      active: number;
      delayed: number;
      failed: number;
    }[]
  >;
  list: () => Promise<DeadLetter[]>;
  /** False when the job is gone. */
  retry: (id: string) => Promise<boolean>;
  discard: (id: string) => Promise<boolean>;
};
