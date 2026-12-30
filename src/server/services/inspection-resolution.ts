import crypto from 'node:crypto';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { CHECKOUT_HOLD_MINUTES } from '../../domain/inventory/rules';
import { DEFAULT_PARCEL_DELIVERY_FEE_AGOROT } from '../../domain/orders/consolidation';
import { formatShekels } from '../../shared/arabic/normalize';
import type { CashCollectionProvider } from '../adapters/cash-collection';
import { cashCollectionEvents, checkoutSessions, inspectionRequests, inventoryReservations, listingPhotos, listingVariants, listings } from '../db/schema';
import { executorFor } from './verified-payment';
import { canonicalReceiptKey, detectPaymentChannel, normalizeReceiptRef } from './receipt-ref';
import { expireStaleHolds } from './inventory-service';
import { enqueueNotificationEvent } from './notification-queue-service';

import { checkDeliveryEligibility, supportsFulfillment } from './checkout-helpers';
import { type InspectionServiceDeps } from './inspection-workflow';

function parseFulfillmentOptions(json: string | null | undefined): Array<'shop_pickup' | 'courier_delivery'> {
  try {
    const parsed = JSON.parse(json ?? '[]');
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is 'shop_pickup' | 'courier_delivery' => v === 'shop_pickup' || v === 'courier_delivery');
    }
  } catch {
    // Default safely below.
  }
  return ['shop_pickup'];
}

export async function collectRequesterInspectionFee(
  deps: InspectionServiceDeps & { cashProvider: CashCollectionProvider },
  staffId: string,
  inspectionId: string,
  params: {
    actualCollectedAgorot: number;
    custodian: 'shop' | 'courier';
    receiptRef?: string;
    idempotencyKey?: string;
  },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  return executorFor(deps.cashProvider)({
    request: params,
    manualReceipt: params?.receiptRef ? normalizeReceiptRef(params.receiptRef) : undefined,
    db: deps.db,
    sqlite: deps.sqlite,
    idempotencyKey: params.idempotencyKey,
    operationType: 'inspection_fee_collection',
    entityId: inspectionId,
    nowIso,
    prepareTx: () => {
      const insp = deps.db
        .select()
        .from(inspectionRequests)
        .where(eq(inspectionRequests.id, inspectionId))
        .get();
      if (!insp) {
        return { ok: false as const, status: 404 as const, error: 'طلب الفحص غير موجود.' };
      }
      if (!insp.finding || insp.feePayer !== 'requester') {
        return {
          ok: false as const,
          status: 409 as const,
          error: 'رسوم هذا الفحص غير مستحقة على المشتري أو لم يصدر التقرير بعد.',
        };
      }
      if (insp.feeCollectionStatus !== 'pending') {
        return { ok: false as const, status: 409 as const, error: 'لا توجد رسوم معلّقة لهذا الفحص.' };
      }
      if (params.actualCollectedAgorot !== insp.feeAgorot) {
        return {
          ok: false as const,
          status: 409 as const,
          error: `قيمة التحصيل (\u2066${formatShekels(params.actualCollectedAgorot)}\u2069) لا تطابق رسوم الفحص (\u2066${formatShekels(insp.feeAgorot)}\u2069).`,
        };
      }

      return {
        ok: true as const,
        data: {
          insp,
          amountAgorot: insp.feeAgorot,
        },
      };
    },
    runExternal: async (prep) =>
      params.receiptRef?.trim()
        ? { receiptRef: normalizeReceiptRef(params.receiptRef) }
        : deps.cashProvider.recordCollection({
            orderId: `insp:${prep.insp.id}`,
            custodian: params.custodian,
            expectedAgorot: prep.amountAgorot,
            actualCollectedAgorot: params.actualCollectedAgorot,
          }),
    commitTx: ({ operationId, external, prepared }) => {
      const insp = deps.db
        .select()
        .from(inspectionRequests)
        .where(eq(inspectionRequests.id, inspectionId))
        .get();
      if (!insp || insp.feeCollectionStatus !== 'pending') {
        return { ok: false as const, status: 409 as const, error: 'لا توجد رسوم معلّقة لهذا الفحص.' };
      }

      deps.db
        .insert(cashCollectionEvents)
        .values({
          id: `csh_${crypto.randomUUID()}`,
          inspectionId: insp.id,
          operationId,
          eventType: 'inspection_fee_receipt',
          custodian: params.custodian,
          receiptRef: external.receiptRef,
          receiptKey: canonicalReceiptKey(external.receiptRef),
          paymentChannel: detectPaymentChannel(external.receiptRef),
          expectedAgorot: prepared.amountAgorot,
          actualAgorot: prepared.amountAgorot,
          deliveryFeeAgorot: 0,
          varianceAgorot: 0,
          recordedById: staffId,
          notes: 'تحصيل رسوم فحص مسبق (₪5)',
          createdAt: nowIso,
        })
        .run();

      deps.db
        .update(inspectionRequests)
        .set({
          feeCollectionStatus: 'collected_cash',
          feeReceiptRef: external.receiptRef,
          updatedAt: nowIso,
        })
        .where(eq(inspectionRequests.id, insp.id))
        .run();

      return {
        ok: true as const,
        inspectionId: insp.id,
        feeCollectionStatus: 'collected_cash' as const,
        receiptRef: external.receiptRef,
      };
    },
  });
}

/**
 * Buyer proceeds from inspection report into a separate 10-minute checkout hold,
 * or declines (releasing the reservation; material_mismatch keeps listing pending_review).
 */
export function decideInspection(
  deps: InspectionServiceDeps,
  buyerId: string,
  inspectionId: string,
  params: {
    action: 'proceed_to_checkout' | 'decline';
    fulfillmentMethod: 'shop_pickup' | 'hub_delivery' | 'direct_courier';
  },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);

    const insp = deps.db
      .select()
      .from(inspectionRequests)
      .where(eq(inspectionRequests.id, inspectionId))
      .get();
    if (!insp) {
      return { ok: false as const, status: 404 as const, error: 'طلب الفحص غير موجود.' };
    }
    if (insp.requesterId !== buyerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية اتخاذ قرار لهذا الفحص.' };
    }
    if (insp.status === 'expired') {
      return {
        ok: false as const,
        status: 410 as const,
        error: 'انتهت مهلة اتخاذ القرار بعد تقرير الفحص وتم تحرير القطعة.',
      };
    }
    if (insp.status !== 'report_ready') {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لا يوجد تقرير فحص جاهز لاتخاذ قرار بشأنه.',
      };
    }

    if (params.action === 'decline') {
      deps.sqlite
        .prepare(
          `UPDATE inventory_reservations
           SET status = 'released', updated_at = ?
           WHERE inspection_id = ? AND kind = 'inspection_hold' AND status = 'active'`,
        )
        .run(nowIso, insp.id);

      deps.db
        .update(inspectionRequests)
        .set({ status: 'declined', decidedAt: nowIso, updatedAt: nowIso })
        .where(eq(inspectionRequests.id, insp.id))
        .run();

      if (insp.finding === 'material_mismatch') {
        deps.db
          .update(listings)
          .set({
            moderationStatus: 'pending_review',
            moderationNote: 'عدم مطابقة جوهري في تقرير الفحص — يرجى تصحيح الوصف والقياسات.',
            updatedAt: nowIso,
          })
          .where(eq(listings.id, insp.listingId))
          .run();
      }

      enqueueNotificationEvent(deps.sqlite, {
        recipientUserId: insp.sellerId, category: 'orders', eventType: 'inspection_update',
        entityType: 'inspection', entityId: insp.id, dedupeKey: `insp_decline:${insp.id}:seller`,
        titleAr: 'تراجع المشتري بعد الفحص',
        bodyAr: insp.finding === 'material_mismatch'
          ? 'تراجع المشتري عن الشراء لوجود ملاحظة عدم مطابقة، وأُحيل الإعلان للمراجعة.'
          : 'تراجع المشتري عن الشراء وعادت قطعتك متاحة للبيع.',
        actionPath: `/my-listings?listingId=${insp.listingId}`,
      }, now);
      return { ok: true as const, status: 'declined' as const };
    }

    const listing = deps.db.select().from(listings).where(eq(listings.id, insp.listingId)).get();
    const variant = deps.db.select().from(listingVariants).where(eq(listingVariants.id, insp.variantId)).get();
    if (!listing || !variant) {
      return { ok: false as const, status: 404 as const, error: 'القطعة غير موجودة.' };
    }
    if (listing.moderationStatus !== 'active' || listing.expiresAt <= nowIso || listing.listingType !== 'sale') {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'الإعلان غير نشط حالياً أو يتطلب تصحيحاً إدارياً قبل إتمام الشراء.',
      };
    }
    if (variant.physicalStock < 1) {
      return { ok: false as const, status: 409 as const, error: 'القطعة لم تعد متوفرة في المخزون.' };
    }
    if (params.fulfillmentMethod === 'hub_delivery') {
      return { ok: false as const, status: 400 as const, error: 'التوصيل المُجمّع من المركز متاح فقط للسلال متعددة البائعين؛ اختر الاستلام من المحل أو التوصيل المباشر.' };
    }
    if (!supportsFulfillment(listing.fulfillmentOptionsJson, params.fulfillmentMethod, { serviceMode: listing.serviceMode, hasInspectionHold: true })) {
      return { ok: false as const, status: 400 as const, error: 'طريقة الاستلام أو التوصيل المختارة غير مدعومة لهذه القطعة.' };
    }
    const deliveryCheck = checkDeliveryEligibility(deps, buyerId, params.fulfillmentMethod);
    if (!deliveryCheck.ok) return deliveryCheck;

    const convertRes = deps.sqlite.prepare(`UPDATE inventory_reservations SET status = 'converted', updated_at = ? WHERE inspection_id = ? AND kind = 'inspection_hold' AND status = 'active'`).run(nowIso, insp.id);
    if (convertRes.changes !== 1) return { ok: false as const, status: 409 as const, error: 'لم يعد حجز الفحص الحصري نشطاً، يرجى التحقق من التوفر.' };

    const photo = deps.db.select({ thumbKey: listingPhotos.thumbKey }).from(listingPhotos).where(eq(listingPhotos.listingId, listing.id)).get();
    const unitPriceAgorot = variant.variantPriceAgorot ?? listing.priceAgorot;
    const checkoutExpiresAt = new Date(now.getTime() + CHECKOUT_HOLD_MINUTES * 60 * 1000).toISOString();
    const checkoutSessionId = `chk_${crypto.randomUUID()}`;
    const quotedDeliveryFeeAgorot = params.fulfillmentMethod === 'shop_pickup' ? 0 : (deps.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_DELIVERY_FEE_AGOROT);

    deps.db.insert(checkoutSessions).values({
      id: checkoutSessionId, buyerId, fulfillmentMethod: params.fulfillmentMethod, status: 'active', quotedDeliveryFeeAgorot,
      itemsSnapshotJson: JSON.stringify([{
        listingId: listing.id, variantId: variant.id, sellerId: listing.sellerId, sellerChannel: listing.sellerChannel,
        listingType: listing.listingType, serviceMode: listing.serviceMode, titleAr: listing.titleAr, descriptionAr: listing.descriptionAr,
        photoUrl: photo ? `/uploads/${photo.thumbKey}` : null, sizeLabel: variant.sizeLabel, colorAr: variant.colorAr,
        quantity: 1, unitPriceAgorot, estimatedValueAgorot: listing.estimatedValueAgorot, offerId: null, inspectionId: insp.id,
      }]),
      expiresAt: checkoutExpiresAt, createdAt: nowIso, updatedAt: nowIso,
    }).run();

    deps.db
      .insert(inventoryReservations)
      .values({
        id: `res_${crypto.randomUUID()}`,
        variantId: variant.id,
        listingId: listing.id,
        holderUserId: buyerId,
        kind: 'checkout_hold',
        qty: 1,
        status: 'active',
        inspectionId: insp.id,
        checkoutSessionId,
        expiresAt: checkoutExpiresAt,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    deps.db
      .update(inspectionRequests)
      .set({ status: 'proceeded', decidedAt: nowIso, updatedAt: nowIso })
      .where(eq(inspectionRequests.id, insp.id))
      .run();

    return {
      ok: true as const,
      status: 'proceeded' as const,
      checkoutSessionId,
      expiresAt: checkoutExpiresAt,
    };
  });

  return tx.immediate();
}

export function listUserInspections(
  deps: InspectionServiceDeps,
  userId: string,
  roleFilter: 'buyer' | 'seller',
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);
  });
  tx.immediate();

  const col = roleFilter === 'buyer' ? inspectionRequests.requesterId : inspectionRequests.sellerId;
  return deps.db
    .select({
      id: inspectionRequests.id,
      listingId: inspectionRequests.listingId,
      variantId: inspectionRequests.variantId,
      listingTitle: listings.titleAr,
      fulfillmentOptionsJson: listings.fulfillmentOptionsJson,
      sizeLabel: listingVariants.sizeLabel,
      colorAr: listingVariants.colorAr,
      status: inspectionRequests.status,
      feeAgorot: inspectionRequests.feeAgorot,
      finding: inspectionRequests.finding,
      reportNotes: inspectionRequests.reportNotes,
      feePayer: inspectionRequests.feePayer,
      feeCollectionStatus: inspectionRequests.feeCollectionStatus,
      feeReceiptRef: roleFilter === 'buyer' ? inspectionRequests.feeReceiptRef : sql<null>`NULL`,
      fulfillmentExpiresAt: inspectionRequests.fulfillmentExpiresAt,
      decisionExpiresAt: inspectionRequests.decisionExpiresAt,
      createdAt: inspectionRequests.createdAt,
    })
    .from(inspectionRequests)
    .innerJoin(listings, eq(inspectionRequests.listingId, listings.id))
    .innerJoin(listingVariants, eq(inspectionRequests.variantId, listingVariants.id))
    .where(
      col === inspectionRequests.requesterId
        ? eq(inspectionRequests.requesterId, userId)
        : eq(inspectionRequests.sellerId, userId),
    )
    .orderBy(desc(inspectionRequests.createdAt))
    .all()
    .map(({ fulfillmentOptionsJson, ...rest }) => ({
      ...rest,
      fulfillmentOptions: parseFulfillmentOptions(fulfillmentOptionsJson),
    }));
}

export function listAdminInspections(deps: InspectionServiceDeps) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const tx = deps.sqlite.transaction(() => {
    expireStaleHolds(deps.sqlite, nowIso);
  });
  tx.immediate();

  return deps.db
    .select({
      id: inspectionRequests.id,
      listingId: inspectionRequests.listingId,
      variantId: inspectionRequests.variantId,
      listingTitle: listings.titleAr,
      sizeLabel: listingVariants.sizeLabel,
      colorAr: listingVariants.colorAr,
      status: inspectionRequests.status,
      feeAgorot: inspectionRequests.feeAgorot,
      finding: inspectionRequests.finding,
      feePayer: inspectionRequests.feePayer,
      feeCollectionStatus: inspectionRequests.feeCollectionStatus,
      feeReceiptRef: inspectionRequests.feeReceiptRef,
      fulfillmentExpiresAt: inspectionRequests.fulfillmentExpiresAt,
      decisionExpiresAt: inspectionRequests.decisionExpiresAt,
      createdAt: inspectionRequests.createdAt,
    })
    .from(inspectionRequests)
    .innerJoin(listings, eq(inspectionRequests.listingId, listings.id))
    .innerJoin(listingVariants, eq(inspectionRequests.variantId, listingVariants.id))
    .where(
      or(
        eq(inspectionRequests.status, 'confirmed_reserved'),
        eq(inspectionRequests.status, 'report_ready'),
        inArray(inspectionRequests.id, deps.db
          .select({ id: cashCollectionEvents.inspectionId })
          .from(cashCollectionEvents)
          .where(eq(cashCollectionEvents.eventType, 'inspection_fee_receipt'))
          .orderBy(desc(cashCollectionEvents.createdAt), desc(cashCollectionEvents.id))
          .limit(30)),
        // The requester still owes the fee after declining or missing the decision deadline.
        and(eq(inspectionRequests.feePayer, 'requester'), eq(inspectionRequests.feeCollectionStatus, 'pending')),
      ),
    )
    .orderBy(desc(inspectionRequests.createdAt))
    .all();
}
