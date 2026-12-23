import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  CHECKOUT_HOLD_MINUTES,
  computeSellerOrderDeadlines,
} from '../../domain/inventory/rules';
import { DEFAULT_PARCEL_DELIVERY_FEE_AGOROT } from '../../domain/orders/consolidation';
import {
  canCancelOrderBeforeCustody,
  determineReturnPolicyCode,
} from '../../domain/orders/state-machine';
import {
  calculateProceeds,
  type ListingType,
  type SellerChannel,
  type ServiceMode,
} from '../../domain/pricing/fees';
import { computeReturnWindowHours } from '../../domain/settlement/ledger';
import type { AppDb } from '../db/connection';
import {
  cartItems,
  checkoutSessions,
  financialOperations,
  inspectionRequests,
  inventoryReservations,
  listingPhotos,
  listingVariants,
  listings,
  offers,
  orderItems,
  orders,
  users,
} from '../db/schema';
import { ensureConsolidationGroup, evaluateConsolidationGroupStatus } from './fulfillment-service';
import { expireStaleHolds, getVariantAvailability } from './inventory-service';

export interface CheckoutServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  now?: () => Date;
  defaultParcelDeliveryFeeAgorot?: number;
  returnWindowHours?: number;
}

export interface CheckoutLineRequest {
  listingId: string;
  variantId: string;
  quantity: number;
  offerId?: string;
}

interface SnapshotItem {
  listingId: string;
  variantId: string;
  sellerId: string;
  sellerChannel: SellerChannel;
  listingType: ListingType;
  serviceMode: ServiceMode;
  titleAr: string;
  descriptionAr: string;
  photoUrl: string | null;
  sizeLabel: string;
  colorAr: string;
  quantity: number;
  unitPriceAgorot: number;
  estimatedValueAgorot: number | null;
  offerId: string | null;
  inspectionId: string | null;
}

function supportsFulfillment(
  optionsJson: string,
  method: 'shop_pickup' | 'hub_delivery' | 'direct_courier',
): boolean {
  let options: string[];
  try {
    const parsed = JSON.parse(optionsJson);
    options = Array.isArray(parsed) ? parsed : ['shop_pickup'];
  } catch {
    options = ['shop_pickup'];
  }
  if (method === 'shop_pickup') {
    return options.includes('shop_pickup');
  }
  return options.includes('courier_delivery');
}

function resolveValidOffer(
  db: AppDb,
  params: {
    offerId: string;
    buyerId: string;
    variantId: string;
    quantity: number;
    nowIso: string;
  },
) {
  const offer = db.select().from(offers).where(eq(offers.id, params.offerId)).get();
  if (!offer) {
    return { ok: false as const, status: 404 as const, error: 'العرض السعري غير موجود.' };
  }
  if (offer.buyerId !== params.buyerId) {
    return {
      ok: false as const,
      status: 403 as const,
      error: 'لا تملك صلاحية استخدام عرض سعري يخص مستخدماً آخر.',
    };
  }
  if (offer.variantId !== params.variantId) {
    return { ok: false as const, status: 400 as const, error: 'العرض السعري لا يطابق هذا المقاس.' };
  }
  if (offer.consumedAt !== null || offer.consumedByOrderId !== null) {
    return {
      ok: false as const,
      status: 409 as const,
      error: 'تم استخدام هذا العرض السعري في طلب سابق بالفعل.',
    };
  }
  if (offer.status !== 'accepted' || offer.agreedPriceAgorot === null) {
    return { ok: false as const, status: 409 as const, error: 'لم يتم قبول العرض السعري بعد.' };
  }
  if (offer.acceptedCheckoutExpiresAt && offer.acceptedCheckoutExpiresAt <= params.nowIso) {
    return { ok: false as const, status: 410 as const, error: 'انتهت مهلة إتمام الطلب للعرض المقبول.' };
  }
  if (params.quantity > offer.maxQuantity) {
    return {
      ok: false as const,
      status: 400 as const,
      error: `العرض المقبول يسري على كمية أقصاها ${offer.maxQuantity} قطعة فقط.`,
    };
  }
  return { ok: true as const, offer, agreedPriceAgorot: offer.agreedPriceAgorot };
}

export function addToCart(
  deps: CheckoutServiceDeps,
  userId: string,
  params: CheckoutLineRequest,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);

    const listing = deps.db.select().from(listings).where(eq(listings.id, params.listingId)).get();
    if (!listing || listing.moderationStatus !== 'active' || listing.expiresAt <= nowIso) {
      return { ok: false as const, status: 404 as const, error: 'القطعة غير متاحة للشراء.' };
    }
    if (listing.listingType === 'donation') {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'التبرعات لا تُضاف لسلة الشراء، بل تُطلب عبر مسار التبرع الخاص.',
      };
    }
    if (listing.sellerId === userId) {
      return { ok: false as const, status: 400 as const, error: 'لا يمكنك شراء قطعتك الخاصة.' };
    }

    const variant = deps.db
      .select()
      .from(listingVariants)
      .where(eq(listingVariants.id, params.variantId))
      .get();
    if (!variant || variant.listingId !== listing.id) {
      return { ok: false as const, status: 404 as const, error: 'المقاس غير موجود.' };
    }

    if (params.offerId) {
      const offerCheck = resolveValidOffer(deps.db, {
        offerId: params.offerId,
        buyerId: userId,
        variantId: variant.id,
        quantity: params.quantity,
        nowIso,
      });
      if (!offerCheck.ok) {
        return offerCheck;
      }
    }

    const avail = getVariantAvailability(deps.sqlite, variant.id, nowIso);
    if (!avail || avail.availableStock < params.quantity) {
      return { ok: false as const, status: 409 as const, error: 'الكمية المطلوبة غير متوفرة حالياً.' };
    }

    const existing = deps.db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.userId, userId), eq(cartItems.variantId, variant.id)))
      .get();

    if (existing) {
      deps.db
        .update(cartItems)
        .set({
          quantity: params.quantity,
          offerId: params.offerId ?? existing.offerId,
        })
        .where(eq(cartItems.id, existing.id))
        .run();
      return { ok: true as const, cartItemId: existing.id };
    }

    const cartItemId = `crt_${crypto.randomUUID()}`;
    deps.db
      .insert(cartItems)
      .values({
        id: cartItemId,
        userId,
        listingId: listing.id,
        variantId: variant.id,
        quantity: params.quantity,
        offerId: params.offerId ?? null,
        createdAt: nowIso,
      })
      .run();

    return { ok: true as const, cartItemId };
  });

  return tx.immediate();
}

export function getCartGroupedBySeller(deps: CheckoutServiceDeps, userId: string) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);
  });
  tx.immediate();

  const rows = deps.db
    .select({
      cartItemId: cartItems.id,
      listingId: cartItems.listingId,
      variantId: cartItems.variantId,
      quantity: cartItems.quantity,
      offerId: cartItems.offerId,
      titleAr: listings.titleAr,
      sellerId: listings.sellerId,
      sellerChannel: listings.sellerChannel,
      serviceMode: listings.serviceMode,
      listingPriceAgorot: listings.priceAgorot,
      sizeLabel: listingVariants.sizeLabel,
      colorAr: listingVariants.colorAr,
      variantPriceAgorot: listingVariants.variantPriceAgorot,
      aliasName: users.aliasName,
      shopName: users.shopName,
      isApprovedMerchant: users.isApprovedMerchant,
    })
    .from(cartItems)
    .innerJoin(listings, eq(cartItems.listingId, listings.id))
    .innerJoin(listingVariants, eq(cartItems.variantId, listingVariants.id))
    .innerJoin(users, eq(listings.sellerId, users.id))
    .where(eq(cartItems.userId, userId))
    .all();

  const groupsMap = new Map<
    string,
    {
      sellerId: string;
      sellerDisplayName: string;
      sellerChannel: SellerChannel;
      serviceMode: ServiceMode;
      items: Array<{
        cartItemId: string;
        listingId: string;
        variantId: string;
        titleAr: string;
        sizeLabel: string;
        colorAr: string;
        quantity: number;
        unitPriceAgorot: number;
        availableStock: number;
        offerId: string | null;
      }>;
    }
  >();

  for (const r of rows) {
    let unitPrice = r.variantPriceAgorot ?? r.listingPriceAgorot;
    let validOfferId: string | null = null;
    if (r.offerId) {
      const offerCheck = resolveValidOffer(deps.db, {
        offerId: r.offerId,
        buyerId: userId,
        variantId: r.variantId,
        quantity: r.quantity,
        nowIso,
      });
      if (offerCheck.ok) {
        unitPrice = offerCheck.agreedPriceAgorot;
        validOfferId = r.offerId;
      }
    }

    const avail = getVariantAvailability(deps.sqlite, r.variantId, nowIso);
    const sellerDisplayName =
      r.sellerChannel === 'merchant' && r.isApprovedMerchant && r.shopName ? r.shopName : r.aliasName;

    const groupKey = `${r.sellerId}::${r.sellerChannel}::${r.serviceMode}`;
    let group = groupsMap.get(groupKey);
    if (!group) {
      group = {
        sellerId: r.sellerId,
        sellerDisplayName,
        sellerChannel: r.sellerChannel,
        serviceMode: r.serviceMode,
        items: [],
      };
      groupsMap.set(groupKey, group);
    }

    group.items.push({
      cartItemId: r.cartItemId,
      listingId: r.listingId,
      variantId: r.variantId,
      titleAr: r.titleAr,
      sizeLabel: r.sizeLabel,
      colorAr: r.colorAr,
      quantity: r.quantity,
      unitPriceAgorot: unitPrice,
      availableStock: avail?.availableStock ?? 0,
      offerId: validOfferId,
    });
  }

  return {
    groups: [...groupsMap.values()],
    defaultParcelDeliveryFeeAgorot:
      deps.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_DELIVERY_FEE_AGOROT,
  };
}

export function removeCartItem(deps: CheckoutServiceDeps, userId: string, cartItemId: string) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const tx = deps.sqlite.transaction(() => {
    const existing = deps.db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.id, cartItemId), eq(cartItems.userId, userId)))
      .get();
    if (!existing) {
      return { ok: false as const, status: 404 as const, error: 'العنصر غير موجود في السلة.' };
    }
    deps.db.delete(cartItems).where(eq(cartItems.id, cartItemId)).run();

    const activeSessions = deps.db
      .select()
      .from(checkoutSessions)
      .where(and(eq(checkoutSessions.buyerId, userId), eq(checkoutSessions.status, 'active')))
      .all();

    const cancelledCheckoutSessionIds: string[] = [];
    for (const session of activeSessions) {
      let matchesVariant = false;
      try {
        const items = JSON.parse(session.itemsSnapshotJson) as Array<{ variantId?: string }>;
        matchesVariant = Array.isArray(items) && items.some((it) => it.variantId === existing.variantId);
      } catch {
        matchesVariant = false;
      }
      if (!matchesVariant) continue;
      deps.db
        .update(checkoutSessions)
        .set({ status: 'cancelled', updatedAt: nowIso })
        .where(eq(checkoutSessions.id, session.id))
        .run();
      deps.sqlite
        .prepare(
          `UPDATE inventory_reservations
           SET status = 'released', updated_at = ?
           WHERE checkout_session_id = ? AND kind = 'checkout_hold' AND status = 'active'`,
        )
        .run(nowIso, session.id);
      cancelledCheckoutSessionIds.push(session.id);
    }

    return { ok: true as const, cancelledCheckoutSessionIds };
  });

  return tx.immediate();
}

/**
 * Reserves exact requested variant quantities for 10 minutes inside BEGIN IMMEDIATE.
 * Rejects duplicate variant IDs and fails atomically if any item lacks available stock.
 */
export function startCheckout(
  deps: CheckoutServiceDeps,
  buyerId: string,
  params: {
    fulfillmentMethod: 'shop_pickup' | 'hub_delivery' | 'direct_courier';
    items?: CheckoutLineRequest[];
  },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + CHECKOUT_HOLD_MINUTES * 60 * 1000).toISOString();

  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);

    // Note: keep independent active holds intact (concurrent multi-round checkout relies on it);
    // only cart-item removal cancels holds referencing the removed variant.
    let lineRequests: CheckoutLineRequest[] = params.items ?? [];
    if (lineRequests.length === 0) {
      const dbCart = deps.db.select().from(cartItems).where(eq(cartItems.userId, buyerId)).all();
      lineRequests = dbCart.map((c) => ({
        listingId: c.listingId,
        variantId: c.variantId,
        quantity: c.quantity,
        offerId: c.offerId ?? undefined,
      }));
    }

    if (lineRequests.length === 0) {
      return { ok: false as const, status: 400 as const, error: 'السلة فارغة.' };
    }

    // Prevent duplicate variant lines from double-counting available stock within one checkout
    const seenVariantIds = new Set<string>();
    for (const req of lineRequests) {
      if (seenVariantIds.has(req.variantId)) {
        return {
          ok: false as const,
          status: 400 as const,
          error: 'لا يمكن تكرار نفس المقاس في أكثر من سطر داخل نفس عملية الدفع.',
        };
      }
      seenVariantIds.add(req.variantId);
    }

    const snapshots: SnapshotItem[] = [];
    const inspectionIdsToConvert: string[] = [];

    for (const req of lineRequests) {
      const listing = deps.db.select().from(listings).where(eq(listings.id, req.listingId)).get();
      if (!listing || listing.moderationStatus !== 'active' || listing.expiresAt <= nowIso) {
        return { ok: false as const, status: 404 as const, error: 'أحد الإعلانات غير متاح حالياً.' };
      }
      if (listing.listingType === 'donation') {
        return { ok: false as const, status: 400 as const, error: 'لا يمكن شراء تبرع مجاني.' };
      }
      if (listing.sellerId === buyerId) {
        return { ok: false as const, status: 400 as const, error: 'لا يمكنك شراء قطعتك.' };
      }
      if (!supportsFulfillment(listing.fulfillmentOptionsJson, params.fulfillmentMethod)) {
        return {
          ok: false as const,
          status: 400 as const,
          error: `الإعلان (${listing.titleAr}) لا يدعم طريقة الاستلام أو التوصيل المختارة.`,
        };
      }

      const variant = deps.db
        .select()
        .from(listingVariants)
        .where(eq(listingVariants.id, req.variantId))
        .get();
      if (!variant || variant.listingId !== listing.id) {
        return { ok: false as const, status: 404 as const, error: 'المقاس المطلوب غير موجود.' };
      }

      const myInspectionHold = deps.sqlite
        .prepare(
          `SELECT r.id, r.inspection_id, i.status AS insp_status
           FROM inventory_reservations r
           INNER JOIN inspection_requests i ON i.id = r.inspection_id
           WHERE r.variant_id = ? AND r.holder_user_id = ? AND r.kind = 'inspection_hold'
             AND r.status = 'active' AND (r.expires_at IS NULL OR r.expires_at > ?)
           LIMIT 1`,
        )
        .get(variant.id, buyerId, nowIso) as
        | { id: string; inspection_id: string; insp_status: string }
        | undefined;

      if (myInspectionHold && myInspectionHold.insp_status === 'confirmed_reserved') {
        return {
          ok: false as const,
          status: 409 as const,
          error: 'الفحص ما زال جارياً على هذه القطعة؛ انتظر تقرير الفحص أولاً.',
        };
      }

      const reservedByOthers = deps.sqlite
        .prepare(
          `SELECT COALESCE(SUM(qty), 0) AS total_reserved
           FROM inventory_reservations
           WHERE variant_id = ? AND status = 'active'
             AND (expires_at IS NULL OR expires_at > ?)
             AND NOT (id = ?)`,
        )
        .get(variant.id, nowIso, myInspectionHold?.id ?? '__none__') as { total_reserved: number };

      const availableForThisBuyer = variant.physicalStock - (reservedByOthers?.total_reserved ?? 0);
      if (availableForThisBuyer < req.quantity) {
        return {
          ok: false as const,
          status: 409 as const,
          error: `الكمية المطلوبة من (${listing.titleAr} - ${variant.sizeLabel}) محجوزة أو غير متوفرة.`,
        };
      }

      let unitPrice = variant.variantPriceAgorot ?? listing.priceAgorot;
      let usedOfferId: string | null = null;
      if (req.offerId) {
        const offerCheck = resolveValidOffer(deps.db, {
          offerId: req.offerId,
          buyerId,
          variantId: variant.id,
          quantity: req.quantity,
          nowIso,
        });
        if (!offerCheck.ok) {
          return offerCheck;
        }
        unitPrice = offerCheck.agreedPriceAgorot;
        usedOfferId = offerCheck.offer.id;
      }

      const photo = deps.db
        .select({ thumbKey: listingPhotos.thumbKey })
        .from(listingPhotos)
        .where(eq(listingPhotos.listingId, listing.id))
        .get();

      if (myInspectionHold) {
        inspectionIdsToConvert.push(myInspectionHold.inspection_id);
      }

      snapshots.push({
        listingId: listing.id,
        variantId: variant.id,
        sellerId: listing.sellerId,
        sellerChannel: listing.sellerChannel,
        listingType: listing.listingType,
        serviceMode: listing.serviceMode,
        titleAr: listing.titleAr,
        descriptionAr: listing.descriptionAr,
        photoUrl: photo ? `/uploads/${photo.thumbKey}` : null,
        sizeLabel: variant.sizeLabel,
        colorAr: variant.colorAr,
        quantity: req.quantity,
        unitPriceAgorot: unitPrice,
        estimatedValueAgorot: listing.estimatedValueAgorot,
        offerId: usedOfferId,
        inspectionId: myInspectionHold?.inspection_id ?? null,
      });
    }

    const checkoutSessionId = `chk_${crypto.randomUUID()}`;
    deps.db
      .insert(checkoutSessions)
      .values({
        id: checkoutSessionId,
        buyerId,
        fulfillmentMethod: params.fulfillmentMethod,
        status: 'active',
        itemsSnapshotJson: JSON.stringify(snapshots),
        expiresAt,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    for (const inspId of inspectionIdsToConvert) {
      deps.sqlite
        .prepare(
          `UPDATE inventory_reservations
           SET status = 'converted', updated_at = ?
           WHERE inspection_id = ? AND kind = 'inspection_hold' AND status = 'active'`,
        )
        .run(nowIso, inspId);
      deps.db
        .update(inspectionRequests)
        .set({ status: 'proceeded', decidedAt: nowIso, updatedAt: nowIso })
        .where(eq(inspectionRequests.id, inspId))
        .run();
    }

    for (const item of snapshots) {
      deps.db
        .insert(inventoryReservations)
        .values({
          id: `res_${crypto.randomUUID()}`,
          variantId: item.variantId,
          listingId: item.listingId,
          holderUserId: buyerId,
          kind: 'checkout_hold',
          qty: item.quantity,
          status: 'active',
          inspectionId: item.inspectionId,
          checkoutSessionId,
          expiresAt,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .run();
    }

    return {
      ok: true as const,
      checkoutSessionId,
      expiresAt,
      items: snapshots,
    };
  });

  return tx.immediate();
}

class AbortCheckoutError extends Error {
  constructor(
    public readonly status: 400 | 409 | 410,
    public readonly errorAr: string,
  ) {
    super(errorAr);
  }
}

/**
 * Submits an active checkout session within the 10-minute hold window, splitting orders
 * by (sellerId, sellerChannel, serviceMode) so mixed personal/merchant/managed items never
 * cross-contaminate policies, consuming accepted offers atomically, and quoting delivery fees.
 */
export function submitCheckout(
  deps: CheckoutServiceDeps,
  buyerId: string,
  checkoutSessionId: string,
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const parcelFeeAgorot = deps.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_DELIVERY_FEE_AGOROT;

  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);

    const session = deps.db
      .select()
      .from(checkoutSessions)
      .where(eq(checkoutSessions.id, checkoutSessionId))
      .get();

    if (!session) {
      return { ok: false as const, status: 404 as const, error: 'جلسة إتمام الطلب غير موجودة.' };
    }
    if (session.buyerId !== buyerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية هذه الجلسة.' };
    }
    if (session.status === 'expired' || session.expiresAt <= nowIso) {
      return {
        ok: false as const,
        status: 410 as const,
        error: 'انتهت مهلة حجز السلة (10 دقائق). أعد بدء إتمام الطلب للتحقق من التوفر.',
      };
    }
    if (session.status !== 'active') {
      return { ok: false as const, status: 409 as const, error: 'تم إرسال هذه الجلسة مسبقاً أو إلغاؤها.' };
    }

    const snapshots = JSON.parse(session.itemsSnapshotJson) as SnapshotItem[];
    for (const item of snapshots) {
      const liveListing = deps.db
        .select({
          titleAr: listings.titleAr,
          fulfillmentOptionsJson: listings.fulfillmentOptionsJson,
          moderationStatus: listings.moderationStatus,
          expiresAt: listings.expiresAt,
          listingType: listings.listingType,
          sellerId: listings.sellerId,
        })
        .from(listings)
        .where(eq(listings.id, item.listingId))
        .get();
      if (
        !liveListing ||
        liveListing.moderationStatus !== 'active' ||
        liveListing.expiresAt <= nowIso ||
        liveListing.listingType === 'donation' ||
        liveListing.sellerId === buyerId
      ) {
        throw new AbortCheckoutError(
          409,
          `الإعلان (${item.titleAr}) لم يعد متاحاً للشراء. أزل القطعة وأعد بدء إتمام الطلب.`,
        );
      }
      if (!supportsFulfillment(liveListing.fulfillmentOptionsJson, session.fulfillmentMethod)) {
        throw new AbortCheckoutError(
          400,
          `الإعلان (${item.titleAr}) لا يدعم طريقة الاستلام أو التوصيل المختارة.`,
        );
      }
    }
    const checkoutGroupId = `grp_${crypto.randomUUID()}`;

    // Group strictly by sellerId + sellerChannel + serviceMode (MVP #11 + #5)
    const orderBuckets = new Map<string, SnapshotItem[]>();
    for (const item of snapshots) {
      const bucketKey = `${item.sellerId}::${item.sellerChannel}::${item.serviceMode}`;
      const list = orderBuckets.get(bucketKey) ?? [];
      list.push(item);
      orderBuckets.set(bucketKey, list);
    }

    const createdOrders: Array<typeof orders.$inferSelect> = [];
    let hubParcelCharged = false;

    for (const bucketItems of orderBuckets.values()) {
      const first = bucketItems[0]!;
      const orderId = `ord_${crypto.randomUUID()}`;
      let subtotalAgorot = 0;
      let commissionAgorot = 0;
      let sellerProceedsAgorot = 0;

      const computedItems = bucketItems.map((item) => {
        const lineTotal = item.unitPriceAgorot * item.quantity;
        const proceeds = calculateProceeds({
          listingType: item.listingType ?? 'sale',
          serviceMode: item.serviceMode,
          salePriceAgorot: lineTotal,
          estimatedValueAgorot:
            item.serviceMode === 'managed'
              ? (item.estimatedValueAgorot ?? item.unitPriceAgorot) * item.quantity
              : null,
        });
        subtotalAgorot += lineTotal;
        commissionAgorot += proceeds.feeAgorot;
        sellerProceedsAgorot += proceeds.netProceedsBeforeInboundAgorot;
        return {
          item,
          lineTotal,
          feeRateBps: proceeds.feeRateBps,
          feeAgorot: proceeds.feeAgorot,
          returnPolicyCode: determineReturnPolicyCode(first.sellerChannel),
          returnWindowHours: deps.returnWindowHours ?? computeReturnWindowHours(first.sellerChannel),
        };
      });

      const deadlines = computeSellerOrderDeadlines(first.sellerChannel, now);
      const commissionRateBps = first.serviceMode === 'managed' ? 2000 : 500;
      const returnPolicyCode = determineReturnPolicyCode(first.sellerChannel);
      const returnWindowHours = deps.returnWindowHours ?? computeReturnWindowHours(first.sellerChannel);

      let quotedDeliveryFeeAgorot = 0;
      let shippingConsentAt: string | null = null;
      if (session.fulfillmentMethod === 'hub_delivery') {
        if (!hubParcelCharged) {
          quotedDeliveryFeeAgorot = parcelFeeAgorot;
          hubParcelCharged = true;
        }
        shippingConsentAt = nowIso;
      } else if (session.fulfillmentMethod === 'direct_courier') {
        quotedDeliveryFeeAgorot = parcelFeeAgorot;
        shippingConsentAt = nowIso;
      }

      const isManagedHubItem = first.serviceMode === 'managed' && session.fulfillmentMethod !== 'direct_courier';

      deps.db
        .insert(orders)
        .values({
          id: orderId,
          checkoutGroupId,
          checkoutSessionId,
          buyerId,
          sellerId: first.sellerId,
          sellerChannel: first.sellerChannel,
          serviceMode: first.serviceMode,
          fulfillmentMethod: session.fulfillmentMethod,
          status: isManagedHubItem ? 'ready_for_handover' : 'pending_seller_confirmation',
          paymentStatus: 'outstanding',
          custodyStatus: isManagedHubItem ? 'at_hub' : 'with_seller',
          arrivedAtHubAt: isManagedHubItem ? nowIso : null,
          confirmedAt: isManagedHubItem ? nowIso : null,
          subtotalAgorot,
          quotedDeliveryFeeAgorot,
          deliveryFeeAgorot: 0,
          shippingConsentAt,
          commissionRateBps,
          commissionAgorot,
          sellerProceedsAgorot,
          returnPolicyCode,
          returnWindowHours,
          confirmByAt: deadlines.confirmByIso,
          readyByAt: deadlines.readyByIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .run();

      for (const comp of computedItems) {
        const { item } = comp;
        const convertHold = deps.sqlite
          .prepare(
            `UPDATE inventory_reservations
             SET status = 'converted', updated_at = ?
             WHERE checkout_session_id = ? AND variant_id = ? AND kind = 'checkout_hold' AND status = 'active' AND qty = ?`,
          )
          .run(nowIso, checkoutSessionId, item.variantId, item.quantity);

        if (convertHold.changes !== 1) {
          throw new AbortCheckoutError(
            409,
            `تعذر تأكيد الحجز للقطعة (${item.titleAr}). انتهى الحجز أو تغير التوفر.`,
          );
        }

        if (item.offerId) {
          const consumeOffer = deps.sqlite
            .prepare(
              `UPDATE offers
               SET consumed_by_order_id = ?, consumed_at = ?, updated_at = ?
               WHERE id = ? AND buyer_id = ? AND variant_id = ? AND status = 'accepted' AND consumed_at IS NULL`,
            )
            .run(orderId, nowIso, nowIso, item.offerId, buyerId, item.variantId);
          if (consumeOffer.changes !== 1) {
            throw new AbortCheckoutError(
              409,
              `العرض السعري المرفق بالقطعة (${item.titleAr}) تم استخدامه مسبقاً أو لم يعد صالحاً.`,
            );
          }
        }

        deps.db
          .insert(orderItems)
          .values({
            id: `ori_${crypto.randomUUID()}`,
            orderId,
            listingId: item.listingId,
            variantId: item.variantId,
            sellerChannel: item.sellerChannel,
            serviceMode: item.serviceMode,
            titleArSnapshot: item.titleAr,
            descriptionArSnapshot: item.descriptionAr ?? '',
            photoUrlSnapshot: item.photoUrl ?? null,
            sizeLabel: item.sizeLabel,
            colorAr: item.colorAr,
            quantity: item.quantity,
            unitPriceAgorot: item.unitPriceAgorot,
            lineTotalAgorot: comp.lineTotal,
            commissionRateBps: comp.feeRateBps,
            commissionAgorot: comp.feeAgorot,
            returnPolicyCode: comp.returnPolicyCode,
            returnWindowHours: comp.returnWindowHours,
            offerId: item.offerId ?? null,
            inspectionId: item.inspectionId ?? null,
          })
          .run();

        deps.db
          .insert(inventoryReservations)
          .values({
            id: `res_${crypto.randomUUID()}`,
            variantId: item.variantId,
            listingId: item.listingId,
            holderUserId: buyerId,
            kind: 'order_allocation',
            qty: item.quantity,
            status: 'active',
            checkoutSessionId,
            orderId,
            expiresAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .run();
      }

      createdOrders.push(deps.db.select().from(orders).where(eq(orders.id, orderId)).get()!);
    }

    deps.db
      .update(checkoutSessions)
      .set({ status: 'submitted', updatedAt: nowIso })
      .where(eq(checkoutSessions.id, checkoutSessionId))
      .run();

    ensureConsolidationGroup(deps.db, {
      checkoutGroupId,
      buyerId,
      fulfillmentMethod: session.fulfillmentMethod,
      nowIso,
    });
    evaluateConsolidationGroupStatus(deps.db, checkoutGroupId, now);

    const variantIds = snapshots.map((s) => s.variantId);
    if (variantIds.length > 0) {
      deps.db
        .delete(cartItems)
        .where(and(eq(cartItems.userId, buyerId), inArray(cartItems.variantId, variantIds)))
        .run();
    }

    return {
      ok: true as const,
      checkoutGroupId,
      orders: createdOrders,
    };
  });

  try {
    return tx.immediate();
  } catch (err) {
    if (err instanceof AbortCheckoutError) {
      return { ok: false as const, status: err.status, error: err.errorAr };
    }
    throw err;
  }
}

export function confirmSellerOrder(deps: CheckoutServiceDeps, sellerId: string, orderId: string) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    if (order.sellerId !== sellerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية تأكيد هذا الطلب.' };
    }
    if (order.status !== 'pending_seller_confirmation') {
      return { ok: false as const, status: 409 as const, error: 'الطلب ليس بانتظار التأكيد.' };
    }

    const confirmedLate = nowIso > order.confirmByAt;

    deps.db
      .update(orders)
      .set({
        status: 'confirmed_preparing',
        confirmedAt: nowIso,
        confirmedLate,
        updatedAt: nowIso,
      })
      .where(eq(orders.id, orderId))
      .run();

    return {
      ok: true as const,
      status: 'confirmed_preparing' as const,
      confirmedLate,
    };
  });

  return tx.immediate();
}

export function cancelSellerOrder(
  deps: CheckoutServiceDeps,
  actorId: string,
  role: string,
  orderId: string,
  reason: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const tx = deps.sqlite.transaction(() => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };

    const isStaff = role === 'staff' || role === 'admin';
    if (!isStaff && order.sellerId !== actorId && order.buyerId !== actorId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية إلغاء هذا الطلب.' };
    }

    const collection = deps.db.select({ id: financialOperations.id }).from(financialOperations)
      .where(and(
        eq(financialOperations.operationType, 'order_collection'),
        eq(financialOperations.entityId, orderId),
        inArray(financialOperations.status, ['pending', 'failed']),
      )).get();
    if (collection) {
      return { ok: false as const, status: 409 as const, error: 'تعذّر الإلغاء حتى تتم مراجعة تحصيل الطلب.' };
    }

    const guard = canCancelOrderBeforeCustody({
      status: order.status,
      custodyStatus: order.custodyStatus,
      paymentStatus: order.paymentStatus,
      fulfillmentMethod: order.fulfillmentMethod,
      quotedDeliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
    });
    if (!guard.ok) {
      return guard;
    }

    deps.sqlite
      .prepare(
        `UPDATE inventory_reservations
         SET status = 'released', updated_at = ?
         WHERE order_id = ? AND status = 'active'`,
      )
      .run(nowIso, orderId);

    deps.db
      .update(orders)
      .set({
        status: 'cancelled',
        custodyStatus: 'cancelled',
        cancelledAt: nowIso,
        cancellationType: 'pre_custody_cancel',
        cancelReason: reason,
        updatedAt: nowIso,
      })
      .where(eq(orders.id, orderId))
      .run();

    return { ok: true as const, status: 'cancelled' as const };
  });

  return tx.immediate();
}

function attachOrderItems(db: AppDb, orderRows: Array<typeof orders.$inferSelect>) {
  if (orderRows.length === 0) return [];
  const items = db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderRows.map((o) => o.id)))
    .all();

  const byOrder = new Map<string, Array<typeof orderItems.$inferSelect>>();
  for (const item of items) {
    const arr = byOrder.get(item.orderId) ?? [];
    arr.push(item);
    byOrder.set(item.orderId, arr);
  }

  return orderRows.map((o) => ({
    ...o,
    items: byOrder.get(o.id) ?? [],
  }));
}

export function listBuyerOrders(deps: CheckoutServiceDeps, buyerId: string) {
  const rows = deps.db
    .select()
    .from(orders)
    .where(eq(orders.buyerId, buyerId))
    .orderBy(desc(orders.createdAt))
    .all();
  return attachOrderItems(deps.db, rows);
}

export function listSellerOrders(deps: CheckoutServiceDeps, sellerId: string) {
  const rows = deps.db
    .select()
    .from(orders)
    .where(eq(orders.sellerId, sellerId))
    .orderBy(desc(orders.createdAt))
    .all();
  return attachOrderItems(deps.db, rows);
}
