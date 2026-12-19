import type Database from 'better-sqlite3';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationDigestMode,
  type NotificationPreferencesData,
} from '../../domain/notifications/rules';

interface PrefRow {
  user_id: string;
  orders_enabled: number;
  messages_enabled: number;
  payouts_enabled: number;
  disputes_enabled: number;
  discovery_enabled: number;
  donations_enabled: number;
  security_enabled: number;
  quiet_hours_enabled: number;
  quiet_start_minutes: number;
  quiet_end_minutes: number;
  lock_screen_private_mode: number;
  digest_mode: NotificationDigestMode;
  updated_at: string;
}

function mapPrefRow(row: PrefRow | undefined): NotificationPreferencesData {
  if (!row) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  return {
    ordersEnabled: Boolean(row.orders_enabled),
    messagesEnabled: Boolean(row.messages_enabled),
    payoutsEnabled: Boolean(row.payouts_enabled),
    disputesEnabled: Boolean(row.disputes_enabled),
    discoveryEnabled: Boolean(row.discovery_enabled),
    donationsEnabled: Boolean(row.donations_enabled),
    securityEnabled: Boolean(row.security_enabled),
    quietHoursEnabled: Boolean(row.quiet_hours_enabled),
    quietStartMinutes: row.quiet_start_minutes,
    quietEndMinutes: row.quiet_end_minutes,
    lockScreenPrivateMode: Boolean(row.lock_screen_private_mode),
    digestMode: row.digest_mode === 'daily' ? 'daily' : 'instant',
  };
}

export function getNotificationPreferences(
  sqlite: Database.Database,
  userId: string,
): NotificationPreferencesData {
  const row = sqlite
    .prepare('SELECT * FROM notification_preferences WHERE user_id = ?')
    .get(userId) as PrefRow | undefined;
  return mapPrefRow(row);
}

export function updateNotificationPreferences(
  sqlite: Database.Database,
  userId: string,
  patch: Partial<NotificationPreferencesData>,
  now = new Date(),
): NotificationPreferencesData {
  const current = getNotificationPreferences(sqlite, userId);
  const next: NotificationPreferencesData = {
    ...current,
    ...patch,
    securityEnabled: true,
  };

  sqlite
    .prepare(
      `INSERT INTO notification_preferences (
        user_id, orders_enabled, messages_enabled, payouts_enabled, disputes_enabled,
        discovery_enabled, donations_enabled, security_enabled,
        quiet_hours_enabled, quiet_start_minutes, quiet_end_minutes,
        lock_screen_private_mode, digest_mode, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        orders_enabled = excluded.orders_enabled,
        messages_enabled = excluded.messages_enabled,
        payouts_enabled = excluded.payouts_enabled,
        disputes_enabled = excluded.disputes_enabled,
        discovery_enabled = excluded.discovery_enabled,
        donations_enabled = excluded.donations_enabled,
        security_enabled = 1,
        quiet_hours_enabled = excluded.quiet_hours_enabled,
        quiet_start_minutes = excluded.quiet_start_minutes,
        quiet_end_minutes = excluded.quiet_end_minutes,
        lock_screen_private_mode = excluded.lock_screen_private_mode,
        digest_mode = excluded.digest_mode,
        updated_at = excluded.updated_at`,
    )
    .run(
      userId,
      next.ordersEnabled ? 1 : 0,
      next.messagesEnabled ? 1 : 0,
      next.payoutsEnabled ? 1 : 0,
      next.disputesEnabled ? 1 : 0,
      next.discoveryEnabled ? 1 : 0,
      next.donationsEnabled ? 1 : 0,
      next.quietHoursEnabled ? 1 : 0,
      next.quietStartMinutes,
      next.quietEndMinutes,
      next.lockScreenPrivateMode ? 1 : 0,
      next.digestMode,
      now.toISOString(),
    );

  return next;
}
