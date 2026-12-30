import type Database from 'better-sqlite3';
import { eq, inArray } from 'drizzle-orm';
import { CATEGORY_SPECS, isAllowedCategory } from '../../domain/listings/rules';
import { DEFAULT_PARCEL_DELIVERY_FEE_AGOROT, computeCollectionDeadline, computeConsolidationDeadline } from '../../domain/orders/consolidation';
import { canArriveAtHub } from '../../domain/orders/state-machine';
import { MANAGED_MIN_ESTIMATE_AGOROT } from '../../domain/pricing/fees';
import type { CashCollectionProvider } from '../adapters/cash-collection';
import type { AppDb } from '../db/connection';
import { consolidationGroups, listingPhotos, listingVariants, listings, orders } from '../db/schema';
import { chargeParcelOnce } from './parcel-fee';
import { enqueueNotificationEvent } from './notification-queue-service';


export interface FulfillmentServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  cashProvider: CashCollectionProvider;
  now?: () => Date;
  defaultParcelDeliveryFeeAgorot?: number;
}

export function ensureConsolidationGroup(
  db: AppDb,
  params: {
    checkoutGroupId: string;
    buyerId: string;
    fulfillmentMethod: 'shop_pickup' | 'hub_delivery' | 'direct_courier';
    nowIso: string;
  },
) {
  const existing = db
    .select()
    .from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, params.checkoutGroupId))
    .get();
  if (existing) return existing;

  db.insert(consolidationGroups)
    .values({
      checkoutGroupId: params.checkoutGroupId,
      buyerId: params.buyerId,
      fulfillmentMethod: params.fulfillmentMethod,
      status: 'waiting_arrivals',
      remindersSentJson: '[]',
      reminderRecordsJson: '[]',
      dispatchedOrderIdsJson: '[]',
      extraShippingConsentAgorot: 0,
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
    })
    .run();

  return db
    .select()
    .from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, params.checkoutGroupId))
    .get()!;
}

/** The seller missed the time to confirm the order or the time to have it ready. */
export function isSellerLate(order: typeof orders.$inferSelect, nowIso: string) {
  return order.custodyStatus === 'with_seller' &&
    (order.readyByAt <= nowIso || (!order.confirmedAt && order.confirmByAt <= nowIso));
}

/**
 * Deterministically evaluates and updates a consolidation group's state based on all
 * current sibling orders and elapsed deadlines, safe to run repeatedly on views/events.
 */
export function evaluateConsolidationGroupStatus(
  db: AppDb,
  checkoutGroupId: string,
  now: Date,
) {
  const nowIso = now.toISOString();
  const group = db
    .select()
    .from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
    .get();
  if (!group) return null;

  const groupOrders = db
    .select()
    .from(orders)
    .where(eq(orders.checkoutGroupId, checkoutGroupId))
    .all();

  const nonCancelled = groupOrders.filter((o) => o.status !== 'cancelled');
  // Also empty when every order was cancelled: then there is nothing left to wait for or decide.
  const pendingOrders = nonCancelled.filter((o) => o.status !== 'completed');
  if (pendingOrders.length === 0) {
    if (group.status !== 'completed') {
      db.update(consolidationGroups)
        .set({ status: 'completed', updatedAt: nowIso })
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .run();
    }
    return db
      .select()
      .from(consolidationGroups)
      .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
      .get()!;
  }

  const dispatchedIds = JSON.parse(group.dispatchedOrderIdsJson || '[]') as string[];
  const hasCompletedPreviousBatch = nonCancelled.some(
    (o) => o.status === 'completed' && dispatchedIds.includes(o.id),
  );

  const pendingHubOrders = pendingOrders.filter((o) => o.fulfillmentMethod !== 'direct_courier');
  const allPendingReadyAtHub =
    pendingHubOrders.length > 0 && pendingHubOrders.every((o) => o.custodyStatus === 'at_hub');

  if (pendingHubOrders.length === pendingOrders.length && allPendingReadyAtHub) {
    for (const s of pendingOrders) {
      if (s.status !== 'ready_for_handover') {
        db.update(orders)
          .set({ status: 'ready_for_handover', updatedAt: nowIso })
          .where(eq(orders.id, s.id))
          .run();
      }
    }

    // They leave the shop together, also when an earlier parcel is still here with its own fee.
    chargeParcelOnce(db, pendingOrders.filter((o) => o.fulfillmentMethod === 'hub_delivery'), 0, nowIso);

    const needFreshCollectionClock =
      group.collectionStartedAt === null ||
      (group.status !== 'ready_for_collection' && hasCompletedPreviousBatch);

    const collectionStartedAt = needFreshCollectionClock ? nowIso : group.collectionStartedAt;
    const collectionExpiresAt = needFreshCollectionClock
      ? computeCollectionDeadline(now)
      : group.collectionExpiresAt;

    const resetReminders = needFreshCollectionClock && hasCompletedPreviousBatch;

    db.update(consolidationGroups)
      .set({
        status: 'ready_for_collection',
        collectionStartedAt,
        collectionExpiresAt,
        ...(resetReminders ? { remindersSentJson: '[]', reminderRecordsJson: '[]' } : {}),
        updatedAt: nowIso,
      })
      .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
      .run();

    return db
      .select()
      .from(consolidationGroups)
      .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
      .get()!;
  }

  const anySellerOverdue = pendingOrders.some((o) => isSellerLate(o, nowIso));
  const consolidationExpired =
    group.consolidationExpiresAt !== null && group.consolidationExpiresAt <= nowIso;

  if (
    (anySellerOverdue || consolidationExpired) &&
    (group.buyerDelayChoice !== 'wait' || consolidationExpired)
  ) {
    if (group.status !== 'delayed_buyer_choice') {
      db.update(consolidationGroups)
        .set({ status: 'delayed_buyer_choice', updatedAt: nowIso })
        .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
        .run();
      const sqlite = (db as unknown as { session?: { client?: Database.Database } }).session?.client;
      if (sqlite) {
        enqueueNotificationEvent(sqlite, {
          recipientUserId: group.buyerId, category: 'orders', eventType: 'order_status_changed',
          entityType: 'consolidation_group', entityId: checkoutGroupId,
          dedupeKey: `group_delayed:${checkoutGroupId}:${group.collectionStartedAt ?? 'initial'}`,
          titleAr: 'تأخر وصول بعض قطع طلبك',
          bodyAr: 'تأخر وصول بعض القطع. اختر من طلباتي انتظار الباقي أو متابعة الطلب بالقطع المتوفرة.',
          actionPath: `/orders?groupId=${checkoutGroupId}`,
        }, now);
      }
    }
  }

  return db
    .select()
    .from(consolidationGroups)
    .where(eq(consolidationGroups.checkoutGroupId, checkoutGroupId))
    .get()!;
}

/**
 * Staff records a managed listing intake (Q41): requires >= ₪30 estimated value,
 * activates listing, records managed_intake_at, and marks all its variants inspected.
 */
export function recordManagedIntake(
  deps: Omit<FulfillmentServiceDeps, 'cashProvider'>,
  listingId: string,
  params?: {
    actorId?: string;
    estimatedValueAgorot?: number;
    note?: string;
    photoIds?: string[];
    measurements?: Record<string, number | undefined>;
  },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const tx = deps.sqlite.transaction(() => {
    const listing = deps.db.select().from(listings).where(eq(listings.id, listingId)).get();
    if (!listing) {
      return { ok: false as const, status: 404 as const, error: 'الإعلان غير موجود.' };
    }
    if (listing.serviceMode !== 'managed') {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'هذا الإعلان ليس ضمن خدمة «خلّيها علينا».',
      };
    }
    if (listing.moderationStatus === 'active' && listing.managedIntakeAt) {
      return {
        ok: true as const,
        listingId: listing.id,
        moderationStatus: 'active' as const,
        managedIntakeAt: listing.managedIntakeAt,
      };
    }
    if (listing.moderationStatus !== 'pending_review') {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لا يمكن تسجيل استلام القطعة إلا للإعلانات التي بانتظار المراجعة.',
      };
    }

    const estimate = params?.estimatedValueAgorot ?? listing.estimatedValueAgorot ?? listing.priceAgorot;
    if (estimate < MANAGED_MIN_ESTIMATE_AGOROT) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'القيمة التقديرية للقطعة في خدمة «خلّيها علينا» يجب أن تكون \u2066₪30\u2069 على الأقل.',
      };
    }

    const existingPhotos = deps.db.select({ id: listingPhotos.id }).from(listingPhotos)
      .where(eq(listingPhotos.listingId, listing.id)).all();
    const newPhotoIds = [...new Set(params?.photoIds ?? [])];
    if (newPhotoIds.length > 0) {
      const candidates = deps.db.select({ id: listingPhotos.id, uploaderId: listingPhotos.uploaderId, listingId: listingPhotos.listingId })
        .from(listingPhotos).where(inArray(listingPhotos.id, newPhotoIds)).all();
      const validIds = candidates.filter((p) => p.listingId === null && (!params?.actorId || p.uploaderId === params.actorId));
      if (validIds.length !== newPhotoIds.length) {
        return { ok: false as const, status: 400 as const, error: 'إحدى الصور المرفقة غير صالحة أو مرتبطة بإعلان آخر.' };
      }
    }

    const parsedPrev = JSON.parse(listing.measurementsJson || '{}') as Record<string, unknown>;
    const mergedMeasurements: Record<string, unknown> = { ...parsedPrev };
    for (const [k, v] of Object.entries(params?.measurements ?? {})) {
      if (v !== undefined) {
        if (!Number.isFinite(v) || v <= 0) {
          return { ok: false as const, status: 400 as const, error: 'القياسات المطلوبة بالسنتيمتر ناقصة أو غير صالحة.' };
        }
        mergedMeasurements[k] = v;
      }
    }
    const missingRequired = isAllowedCategory(listing.category)
      ? CATEGORY_SPECS[listing.category].requiredMeasurements.filter((key) => {
          const val = mergedMeasurements[key];
          return typeof val !== 'number' || !Number.isFinite(val) || val <= 0;
        })
      : [];
    if (existingPhotos.length + newPhotoIds.length < 1 || missingRequired.length > 0) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'أضف صورة القطعة والقياسات المطلوبة بالسنتيمتر قبل تفعيل إعلان «خلّيها علينا».',
      };
    }

    newPhotoIds.forEach((photoId, idx) => {
      deps.db.update(listingPhotos)
        .set({ listingId: listing.id, sortOrder: existingPhotos.length + idx })
        .where(eq(listingPhotos.id, photoId)).run();
    });

    deps.db
      .update(listings)
      .set({
        estimatedValueAgorot: estimate,
        measurementsJson: JSON.stringify(mergedMeasurements),
        moderationStatus: 'active',
        archiveReason: null,
        managedIntakeAt: listing.managedIntakeAt ?? nowIso,
        isInspected: true,
        moderationNote: params?.note ?? 'تم استلام وفحص القطعة ضمن خدمة خلّيها علينا.',
        updatedAt: nowIso,
      })
      .where(eq(listings.id, listing.id))
      .run();

    deps.db
      .update(listingVariants)
      .set({ isInspected: true })
      .where(eq(listingVariants.listingId, listing.id))
      .run();

    if (listing.sellerId !== params?.actorId) {
      enqueueNotificationEvent(deps.sqlite, {
        recipientUserId: listing.sellerId,
        category: 'orders',
        eventType: 'listing_moderated',
        entityType: 'listing',
        entityId: listing.id,
        dedupeKey: `managed_intake:${listing.id}:${listing.updatedAt}`,
        titleAr: 'تم استلام ونشر قطعتك في «خلّيها علينا»',
        bodyAr: `تم فحص ونشر "${listing.titleAr}" وهي متاحة الآن للمشترين.`,
        actionPath: `/items/${listing.id}`,
        payload: { listingId: listing.id, status: 'active' },
      }, new Date(nowIso));
    }

    return {
      ok: true as const,
      listingId: listing.id,
      moderationStatus: 'active' as const,
      managedIntakeAt: listing.managedIntakeAt ?? nowIso,
    };
  });

  return tx.immediate();
}

/**
 * Marks a confirmed seller order as arrived at the Jenin hub (strict state transition guard).
 * Starts the 7-day consolidation clock on the first arrival without resetting it later.
 */
export function markOrderArrivedAtHub(deps: Omit<FulfillmentServiceDeps, 'cashProvider'>, orderId: string) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) {
      return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    }

    const guard = canArriveAtHub({
      status: order.status,
      custodyStatus: order.custodyStatus,
      paymentStatus: order.paymentStatus,
      fulfillmentMethod: order.fulfillmentMethod,
      quotedDeliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
    });
    if (!guard.ok) {
      return guard;
    }

    deps.db
      .update(orders)
      .set({
        custodyStatus: 'at_hub',
        arrivedAtHubAt: nowIso,
        updatedAt: nowIso,
      })
      .where(eq(orders.id, order.id))
      .run();

    const group = ensureConsolidationGroup(deps.db, {
      checkoutGroupId: order.checkoutGroupId,
      buyerId: order.buyerId,
      fulfillmentMethod: order.fulfillmentMethod,
      nowIso,
    });

    if (!group.consolidationStartedAt) {
      deps.db
        .update(consolidationGroups)
        .set({
          consolidationStartedAt: nowIso,
          consolidationExpiresAt: computeConsolidationDeadline(now),
          updatedAt: nowIso,
        })
        .where(eq(consolidationGroups.checkoutGroupId, group.checkoutGroupId))
        .run();
    }

    const updatedGroup = evaluateConsolidationGroupStatus(
      deps.db,
      group.checkoutGroupId,
      now,
    )!;
    return { ok: true as const, group: updatedGroup };
  });

  return tx.immediate();
}

export function getConsolidationGroupView(
  deps: Omit<FulfillmentServiceDeps, 'cashProvider'>,
  viewerId: string,
  role: string,
  checkoutGroupId: string,
) {
  const now = (deps.now ?? (() => new Date()))();
  const requiredExtraFeeAgorot =
    deps.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_DELIVERY_FEE_AGOROT;

  const tx = deps.sqlite.transaction(() => {
    const groupOrders = deps.db
      .select()
      .from(orders)
      .where(eq(orders.checkoutGroupId, checkoutGroupId))
      .all();

    if (groupOrders.length === 0) {
      return { ok: false as const, status: 404 as const, error: 'المجموعة غير موجودة.' };
    }

    const isStaff = role === 'staff' || role === 'admin';
    const buyerId = groupOrders[0]!.buyerId;
    if (!isStaff && buyerId !== viewerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية عرض هذه المجموعة.' };
    }

    const evaluatedGroup = evaluateConsolidationGroupStatus(deps.db, checkoutGroupId, now);
    const refreshedOrders = deps.db
      .select()
      .from(orders)
      .where(eq(orders.checkoutGroupId, checkoutGroupId))
      .all();

    return {
      ok: true as const,
      group: evaluatedGroup,
      orders: refreshedOrders,
      defaultParcelDeliveryFeeAgorot: requiredExtraFeeAgorot,
    };
  });

  return tx.immediate();
}
