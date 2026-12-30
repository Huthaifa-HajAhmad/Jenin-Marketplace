import type Database from 'better-sqlite3';
import { enqueueNotificationEvent } from './notification-queue-service';

export function notifyOfferCreated(
  sqlite: Database.Database,
  offer: { id: string; sellerId: string; status: string },
  listingTitle: string,
  now: Date,
) {
  if (offer.status === 'rejected') return;
  enqueueNotificationEvent(sqlite, {
    recipientUserId: offer.sellerId,
    category: 'orders',
    eventType: 'offer_update',
    entityType: 'offer',
    entityId: offer.id,
    dedupeKey: `offer_new:${offer.id}`,
    titleAr: 'وصلك عرض سعر جديد',
    bodyAr: `قدّم مشترٍ عرضاً على "${listingTitle}".`,
    actionPath: `/my-listings?offerId=${offer.id}`,
  }, now);
}

export function notifyOfferResponded(
  sqlite: Database.Database,
  params: {
    offer: { id: string; buyerId: string; sellerId: string };
    actorId: string;
    action: 'accept' | 'reject' | 'counter';
    now: Date;
  },
) {
  const { offer, actorId, action, now } = params;
  const recipientUserId = actorId === offer.sellerId ? offer.buyerId : offer.sellerId;
  const isBuyerRecipient = recipientUserId === offer.buyerId;
  const titleAr = action === 'accept'
    ? 'تم قبول العرض السعري'
    : action === 'counter'
      ? 'وصلك عرض سعري مقابل'
      : 'تم رفض العرض السعري';
  const bodyAr = action === 'accept' && isBuyerRecipient
    ? 'يمكنك الآن إضافة القطعة بالسعر المتفق عليه قبل انتهاء المهلة.'
    : action === 'accept'
      ? 'وافق المشتري على سعرك. ننتظر إتمام الطلب.'
      : action === 'counter'
        ? 'راجع السعر المقابل واختر القبول أو الرد بعرض آخر.'
        : 'يمكنك مراجعة تفاصيل العرض في التطبيق.';
  enqueueNotificationEvent(sqlite, {
    recipientUserId,
    category: 'orders',
    eventType: 'offer_update',
    entityType: 'offer',
    entityId: offer.id,
    dedupeKey: `offer_resp:${offer.id}:${action}:${now.toISOString()}`,
    titleAr,
    bodyAr,
    actionPath: isBuyerRecipient ? `/orders?offerId=${offer.id}` : `/my-listings?offerId=${offer.id}`,
  }, now);
}
