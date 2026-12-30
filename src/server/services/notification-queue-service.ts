import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  buildLockScreenPreview,
  computeDailyDigestDeliverAtIso,
  computeQuietHoursResumeAtIso,
  isCategoryEnabled,
  isWithinQuietHours,
  type NotificationCategory,
  type NotificationDeliveryStatus,
  type NotificationEventType,
  type NotificationPreferencesData,
} from '../../domain/notifications/rules';
import { getNotificationPreferences } from './notification-preferences-service';

export { getNotificationPreferences, updateNotificationPreferences } from './notification-preferences-service';

export interface NotificationItemDto {
  id: string;
  category: NotificationCategory;
  eventType: string;
  entityType: string;
  entityId: string;
  titleAr: string;
  bodyAr: string;
  lockScreenTitleAr: string;
  lockScreenBodyAr: string;
  actionPath: string | null;
  deliveryStatus: NotificationDeliveryStatus;
  deliverAfterAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  createdAt: string;
}

interface NotifRow {
  id: string;
  recipient_user_id: string;
  category: NotificationCategory;
  event_type: string;
  entity_type: string;
  entity_id: string;
  title_ar: string;
  body_ar: string;
  lock_screen_title_ar: string;
  lock_screen_body_ar: string;
  action_path: string | null;
  delivery_status: NotificationDeliveryStatus;
  deliver_after_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  created_at: string;
}

function mapNotifRow(row: NotifRow): NotificationItemDto {
  return {
    id: row.id,
    category: row.category,
    eventType: row.event_type,
    entityType: row.entity_type,
    entityId: row.entity_id,
    titleAr: row.title_ar,
    bodyAr: row.body_ar,
    lockScreenTitleAr: row.lock_screen_title_ar,
    lockScreenBodyAr: row.lock_screen_body_ar,
    actionPath: row.action_path,
    deliveryStatus: row.delivery_status,
    deliverAfterAt: row.deliver_after_at,
    deliveredAt: row.delivered_at,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

export function enqueueNotificationEvent(
  sqlite: Database.Database,
  input: {
    recipientUserId: string;
    category: NotificationCategory;
    eventType: NotificationEventType;
    entityType: string;
    entityId: string;
    dedupeKey?: string;
    titleAr: string;
    bodyAr: string;
    actionPath?: string | null;
    payload?: Record<string, unknown>;
  },
  now = new Date(),
): { id: string; inserted: boolean } {
  const prefs = getNotificationPreferences(sqlite, input.recipientUserId);
  const preview = buildLockScreenPreview({
    category: input.category,
    titleAr: input.titleAr,
    bodyAr: input.bodyAr,
    lockScreenPrivateMode: prefs.lockScreenPrivateMode,
  });

  const id = `ntf_${crypto.randomUUID().slice(0, 12)}`;
  const res = sqlite
    .prepare(
      `INSERT OR IGNORE INTO notification_events (
        id, recipient_user_id, category, event_type, entity_type, entity_id, dedupe_key,
        title_ar, body_ar, lock_screen_title_ar, lock_screen_body_ar, action_path,
        payload_json, delivery_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
    )
    .run(
      id,
      input.recipientUserId,
      input.category,
      input.eventType,
      input.entityType,
      input.entityId,
      input.dedupeKey ?? null,
      input.titleAr,
      input.bodyAr,
      preview.lockScreenTitleAr,
      preview.lockScreenBodyAr,
      input.actionPath ?? null,
      JSON.stringify(input.payload ?? {}),
      now.toISOString(),
    );

  return { id, inserted: res.changes > 0 };
}

export function processNotificationQueue(
  sqlite: Database.Database,
  now = new Date(),
  recipientUserId?: string,
): {
  processedCount: number;
  deliveredCount: number;
  deferredCount: number;
  suppressedCount: number;
  deliveredItems: Array<NotificationItemDto & { recipientUserId: string }>;
} {
  const nowIso = now.toISOString();
  const whereUser = recipientUserId ? 'AND recipient_user_id = ?' : '';
  const probeArgs: unknown[] = recipientUserId ? [nowIso, recipientUserId] : [nowIso];
  // Avoid acquiring a BEGIN IMMEDIATE write lock when nothing is queued or due.
  const hasPending = sqlite
    .prepare(
      `SELECT 1 FROM notification_events
       WHERE (
         delivery_status = 'queued'
         OR (delivery_status IN ('deferred_quiet_hours', 'deferred_digest') AND (deliver_after_at IS NULL OR deliver_after_at <= ?))
       ) ${whereUser}
       LIMIT 1`,
    )
    .get(...probeArgs);
  if (!hasPending) {
    return { processedCount: 0, deliveredCount: 0, deferredCount: 0, suppressedCount: 0, deliveredItems: [] };
  }

  const runTx = sqlite.transaction(() => {
    const args: unknown[] = [nowIso];
    if (recipientUserId) args.push(recipientUserId);

    const pending = sqlite
      .prepare(
        `SELECT * FROM notification_events
         WHERE (
           delivery_status = 'queued'
           OR (delivery_status IN ('deferred_quiet_hours', 'deferred_digest') AND (deliver_after_at IS NULL OR deliver_after_at <= ?))
         ) ${whereUser}
         ORDER BY created_at ASC`,
      )
      .all(...args) as NotifRow[];

    const prefsCache = new Map<string, NotificationPreferencesData>();
    let deliveredCount = 0;
    let deferredCount = 0;
    let suppressedCount = 0;
    const deliveredItems: Array<NotificationItemDto & { recipientUserId: string }> = [];

    const updateStmt = sqlite.prepare(
      `UPDATE notification_events
       SET delivery_status = ?, deliver_after_at = ?, delivered_at = ?,
           lock_screen_title_ar = ?, lock_screen_body_ar = ?
       WHERE id = ?`,
    );

    for (const row of pending) {
      let prefs = prefsCache.get(row.recipient_user_id);
      if (!prefs) {
        prefs = getNotificationPreferences(sqlite, row.recipient_user_id);
        prefsCache.set(row.recipient_user_id, prefs);
      }

      const preview = buildLockScreenPreview({
        category: row.category,
        titleAr: row.title_ar,
        bodyAr: row.body_ar,
        lockScreenPrivateMode: prefs.lockScreenPrivateMode,
      });

      if (!isCategoryEnabled(row.category, prefs)) {
        updateStmt.run('suppressed', null, null, preview.lockScreenTitleAr, preview.lockScreenBodyAr, row.id);
        suppressedCount += 1;
        continue;
      }

      if (row.category === 'discovery' && prefs.digestMode === 'daily' && row.delivery_status === 'queued') {
        const deliverAt = computeDailyDigestDeliverAtIso(now, prefs);
        updateStmt.run(
          'deferred_digest',
          deliverAt,
          null,
          preview.lockScreenTitleAr,
          preview.lockScreenBodyAr,
          row.id,
        );
        deferredCount += 1;
        continue;
      }

      if (row.category !== 'security' && isWithinQuietHours(now, prefs)) {
        const resumeAt = computeQuietHoursResumeAtIso(now, prefs);
        updateStmt.run(
          'deferred_quiet_hours',
          resumeAt,
          null,
          preview.lockScreenTitleAr,
          preview.lockScreenBodyAr,
          row.id,
        );
        deferredCount += 1;
        continue;
      }

      updateStmt.run('delivered', null, nowIso, preview.lockScreenTitleAr, preview.lockScreenBodyAr, row.id);
      deliveredCount += 1;
      deliveredItems.push({
        ...mapNotifRow({
          ...row,
          delivery_status: 'delivered',
          deliver_after_at: null,
          delivered_at: nowIso,
          lock_screen_title_ar: preview.lockScreenTitleAr,
          lock_screen_body_ar: preview.lockScreenBodyAr,
        }),
        recipientUserId: row.recipient_user_id,
      });
    }

    return { processedCount: pending.length, deliveredCount, deferredCount, suppressedCount, deliveredItems };
  });

  return runTx.immediate();
}

export function listUserNotifications(
  sqlite: Database.Database,
  userId: string,
  opts: { category?: string; unreadOnly?: boolean; includeDeferred?: boolean; limit?: number } = {},
): { items: NotificationItemDto[]; unreadCount: number; deferredCount: number } {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const statuses = opts.includeDeferred
    ? "('delivered', 'deferred_quiet_hours', 'deferred_digest')"
    : "('delivered')";
  const conds: string[] = ['recipient_user_id = ?', `delivery_status IN ${statuses}`];
  const args: unknown[] = [userId];

  if (opts.category && opts.category !== 'all') {
    conds.push('category = ?');
    args.push(opts.category);
  }
  if (opts.unreadOnly) {
    conds.push('read_at IS NULL');
  }

  const rows = sqlite
    .prepare(
      `SELECT * FROM notification_events
       WHERE ${conds.join(' AND ')}
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
    )
    .all(...args, limit) as NotifRow[];

  const counts = sqlite
    .prepare(
      `SELECT
        SUM(CASE WHEN delivery_status = 'delivered' AND read_at IS NULL THEN 1 ELSE 0 END) AS unread_count,
        SUM(CASE WHEN delivery_status IN ('deferred_quiet_hours', 'deferred_digest') THEN 1 ELSE 0 END) AS deferred_count
       FROM notification_events
       WHERE recipient_user_id = ?`,
    )
    .get(userId) as { unread_count: number | null; deferred_count: number | null };

  return {
    items: rows.map(mapNotifRow),
    unreadCount: counts.unread_count ?? 0,
    deferredCount: counts.deferred_count ?? 0,
  };
}

export function markNotificationRead(
  sqlite: Database.Database,
  userId: string,
  notificationId: string,
  now = new Date(),
): { ok: true; readAt: string } | { ok: false; status: 404; error: string } {
  const row = sqlite
    .prepare(
      `SELECT id, read_at FROM notification_events
       WHERE id = ? AND recipient_user_id = ? AND delivery_status = 'delivered'`,
    )
    .get(notificationId, userId) as { id: string; read_at: string | null } | undefined;

  if (!row) {
    return { ok: false, status: 404, error: 'الإشعار غير موجود.' };
  }
  const readAt = row.read_at ?? now.toISOString();
  if (!row.read_at) {
    sqlite.prepare('UPDATE notification_events SET read_at = ? WHERE id = ?').run(readAt, notificationId);
  }
  return { ok: true, readAt };
}

export function markAllNotificationsRead(
  sqlite: Database.Database,
  userId: string,
  category?: string,
  now = new Date(),
): { updatedCount: number } {
  const nowIso = now.toISOString();
  if (category && category !== 'all') {
    const res = sqlite
      .prepare(
        `UPDATE notification_events
         SET read_at = ?
         WHERE recipient_user_id = ? AND delivery_status = 'delivered' AND read_at IS NULL AND category = ?`,
      )
      .run(nowIso, userId, category);
    return { updatedCount: res.changes };
  }
  const res = sqlite
    .prepare(
      `UPDATE notification_events
       SET read_at = ?
       WHERE recipient_user_id = ? AND delivery_status = 'delivered' AND read_at IS NULL`,
    )
    .run(nowIso, userId);
  return { updatedCount: res.changes };
}
