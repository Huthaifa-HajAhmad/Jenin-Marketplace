import type Database from 'better-sqlite3';

/**
 * Marks one conversation as read for one member. Messages still waiting for quiet
 * hours or the daily summary count as seen too, so they are not announced later.
 */
export function markThreadRead(
  sqlite: Database.Database,
  userId: string,
  threadId: string,
  now: Date,
): { updatedCount: number } {
  const nowIso = now.toISOString();
  const { changes } = sqlite
    .prepare(
      `UPDATE notification_events
       SET read_at = ?, delivered_at = COALESCE(delivered_at, ?), delivery_status = 'delivered', deliver_after_at = NULL
       WHERE recipient_user_id = ? AND category = 'messages' AND entity_id = ?
         AND read_at IS NULL AND delivery_status != 'suppressed'`,
    )
    .run(nowIso, nowIso, userId, threadId);
  return { updatedCount: changes };
}
