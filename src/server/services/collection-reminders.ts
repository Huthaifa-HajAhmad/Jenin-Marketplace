import type Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { COLLECTION_REMINDER_DAYS, computeDueCollectionReminders } from '../../domain/orders/consolidation';
import type { AppDb } from '../db/connection';
import { consolidationGroups } from '../db/schema';
import { evaluateConsolidationGroupStatus } from './fulfillment-consolidation';
import { enqueueNotificationEvent } from './notification-queue-service';

interface ReminderDeps {
  db: AppDb;
  sqlite: Database.Database;
  now?: () => Date;
}

interface ReminderRecord {
  day: number;
  queuedAt: string;
  deliveryStatus: string;
}

/** Items that wait at the shop for their buyer, whatever happens to the rest of the same purchase. */
const HAS_WAITING_PICKUP = `EXISTS (
  SELECT 1 FROM orders o
  WHERE o.checkout_group_id = consolidation_groups.checkout_group_id AND o.status = 'ready_for_handover'
    AND o.custody_status = 'at_hub' AND o.fulfillment_method = 'shop_pickup')`;

/** Reminds one buyer to collect. Each reminder day is sent once, and again only after the collection time restarts. */
export function checkCollectionReminders(deps: ReminderDeps, checkoutGroupId: string) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  return deps.sqlite.transaction(() => {
    const group = evaluateConsolidationGroupStatus(deps.db, checkoutGroupId, now);
    if (!group) return { ok: false as const, status: 404 as const, error: 'المجموعة غير موجودة.' };

    const alreadySent = JSON.parse(group.remindersSentJson) as number[];
    const records = JSON.parse(group.reminderRecordsJson) as ReminderRecord[];
    const isWaiting = deps.sqlite
      .prepare(`SELECT 1 FROM consolidation_groups WHERE checkout_group_id = ? AND ${HAS_WAITING_PICKUP}`)
      .get(checkoutGroupId) !== undefined;
    const { collectionStartedAt } = group;
    const due = isWaiting && collectionStartedAt
      ? computeDueCollectionReminders(new Date(collectionStartedAt), now, alreadySent)
      : [];
    if (due.length === 0) return { ok: true as const, sentNow: due, allSent: alreadySent, records };

    // After a missed day the buyer gets one message, for the latest day.
    const day = due.at(-1)!;
    enqueueNotificationEvent(deps.sqlite, {
      recipientUserId: group.buyerId,
      category: 'orders',
      eventType: 'order_status_changed',
      entityType: 'consolidation_group',
      entityId: checkoutGroupId,
      dedupeKey: `collection_reminder:${checkoutGroupId}:${collectionStartedAt}:day${day}`,
      titleAr: `تذكير باستلام طلبك (اليوم ${day})`,
      bodyAr: 'طلبك جاهز في المحل. استلمه قبل انتهاء مهلة الاستلام الظاهرة في صفحة طلباتك.',
      actionPath: `/orders?groupId=${checkoutGroupId}`,
      payload: { checkoutGroupId, day },
    }, now);

    const allSent = [...alreadySent, ...due].sort((a, b) => a - b);
    const nextRecords = [...records, ...due.map((sentDay) => ({ day: sentDay, queuedAt: nowIso, deliveryStatus: 'queued_in_app' }))];
    deps.db.update(consolidationGroups)
      .set({ remindersSentJson: JSON.stringify(allSent), reminderRecordsJson: JSON.stringify(nextRecords), updatedAt: nowIso })
      .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
      .run();
    return { ok: true as const, sentNow: due, allSent, records: nextRecords };
  }).immediate();
}

/** Sends every reminder that is due. The hourly maintenance calls this, so no reminder depends on staff opening a page. */
export function sendDueCollectionReminders(deps: { db: AppDb; sqlite: Database.Database }, now: Date): number {
  const firstReminderMs = COLLECTION_REMINDER_DAYS[0] * 24 * 60 * 60 * 1000;
  const groupIds = deps.sqlite.prepare<[string, string], string>(`
    SELECT checkout_group_id FROM consolidation_groups
    WHERE collection_started_at <= ? AND collection_expires_at > ? AND ${HAS_WAITING_PICKUP}
  `).pluck().all(new Date(now.getTime() - firstReminderMs).toISOString(), now.toISOString());
  const results = groupIds.map((id) => checkCollectionReminders({ ...deps, now: () => now }, id));
  return results.filter((result) => result.ok && result.sentNow.length > 0).length;
}
