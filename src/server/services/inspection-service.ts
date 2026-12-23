import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  CHECKOUT_HOLD_MINUTES,
  DEFAULT_INSPECTION_DECISION_HOURS,
  determineInspectionFeePayer,
  type InspectionFinding,
} from '../../domain/inventory/rules';
import { OPTIONAL_INSPECTION_FEE_AGOROT } from '../../domain/pricing/fees';
import { formatShekels } from '../../shared/arabic/normalize';
import type { CashCollectionProvider } from '../adapters/cash-collection';
import type { AppDb } from '../db/connection';
import {
  cashCollectionEvents,
  checkoutSessions,
  inspectionRequests,
  inventoryReservations,
  ledgerEntries,
  listingPhotos,
  listingVariants,
  listings,
} from '../db/schema';
import { executorFor } from './verified-payment';
import { canonicalReceiptKey, detectPaymentChannel, normalizeReceiptRef } from './receipt-ref';
import { expireStaleHolds, getVariantAvailability } from './inventory-service';
import { invalidateUnpaidSettlementsForSeller } from './settlement-service';

export const DEFAULT_INSPECTION_COMPLETION_HOURS = 72;

export interface InspectionServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  cashProvider?: CashCollectionProvider;
  now?: () => Date;
  decisionWindowHours?: number;
  inspectionCompletionHours?: number;
}

/**
 * Buyer submits an inspection request. Does NOT reserve the item yet (Q22, MVP #10);
 * reservation starts only when the seller confirms.
 */
export function requestInspection(
  deps: InspectionServiceDeps,
  buyerId: string,
  listingId: string,
  variantId: string,
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const listing = deps.db.select().from(listings).where(eq(listings.id, listingId)).get();
  if (!listing || listing.moderationStatus !== 'active' || listing.expiresAt <= nowIso) {
    return { ok: false as const, status: 404 as const, error: 'القطعة غير متاحة حالياً.' };
  }
  if (listing.sellerId === buyerId) {
    return { ok: false as const, status: 400 as const, error: 'لا يمكنك طلب فحص لقطعتك الخاصة.' };
  }
  if (listing.listingType === 'donation') {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'لا تنطبق رسوم الفحص الاختيارية على التبرعات المجانية.',
    };
  }
  if (listing.serviceMode === 'managed') {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'القطعة ضمن خدمة خلّيها علينا وتشمل الفحص المسبق ولا تُحاسب برسوم فحص إضافية.',
    };
  }

  const variant = deps.db.select().from(listingVariants).where(eq(listingVariants.id, variantId)).get();
  if (!variant || variant.listingId !== listingId) {
    return { ok: false as const, status: 404 as const, error: 'المقاس المحدد غير موجود.' };
  }
  if (variant.physicalStock < 1) {
    return { ok: false as const, status: 409 as const, error: 'لا يوجد مخزون متاح لهذا المقاس.' };
  }

  const id = `insp_${crypto.randomUUID()}`;
  deps.db
    .insert(inspectionRequests)
    .values({
      id,
      listingId,
      variantId,
      requesterId: buyerId,
      sellerId: listing.sellerId,
      status: 'requested',
      feeAgorot: OPTIONAL_INSPECTION_FEE_AGOROT,
      feeCollectionStatus: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .run();

  const created = deps.db.select().from(inspectionRequests).where(eq(inspectionRequests.id, id)).get()!;
  return { ok: true as const, inspection: created };
}

/**
 * Seller confirms inspection request -> exclusively reserves 1 unit of the variant
 * for the requester with a bounded fulfillment deadline so abandoned inspections
 * automatically release inventory.
 */
export function confirmInspectionRequest(
  deps: InspectionServiceDeps,
  sellerId: string,
  inspectionId: string,
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const completionHours = deps.inspectionCompletionHours ?? DEFAULT_INSPECTION_COMPLETION_HOURS;
  const fulfillmentExpiresAt = new Date(
    now.getTime() + completionHours * 60 * 60 * 1000,
  ).toISOString();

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
    if (insp.sellerId !== sellerId) {
      return { ok: false as const, status: 403 as const, error: 'لا تملك صلاحية تأكيد هذا الطلب.' };
    }
    if (insp.status !== 'requested') {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'تم التعامل مع طلب الفحص مسبقاً أو تم إلغاؤه.',
      };
    }

    const avail = getVariantAvailability(deps.sqlite, insp.variantId, nowIso);
    if (!avail || avail.availableStock < 1) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'القطعة محجوزة حالياً أو نفد مخزونها، لا يمكن تأكيد الفحص.',
      };
    }

    deps.db
      .insert(inventoryReservations)
      .values({
        id: `res_${crypto.randomUUID()}`,
        variantId: insp.variantId,
        listingId: insp.listingId,
        holderUserId: insp.requesterId,
        kind: 'inspection_hold',
        qty: 1,
        status: 'active',
        inspectionId: insp.id,
        expiresAt: fulfillmentExpiresAt,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

    deps.db
      .update(inspectionRequests)
      .set({
        status: 'confirmed_reserved',
        sellerConfirmedAt: nowIso,
        fulfillmentExpiresAt,
        updatedAt: nowIso,
      })
      .where(eq(inspectionRequests.id, insp.id))
      .run();

    const updated = deps.db
      .select()
      .from(inspectionRequests)
      .where(eq(inspectionRequests.id, insp.id))
      .get()!;
    return { ok: true as const, inspection: updated };
  });

  return tx.immediate();
}

/**
 * Staff submits inspection report -> starts the configurable decision countdown.
 * Marks only the inspected variant as inspected, immediately moves material_mismatch
 * listings to pending_review so they cannot return to public sale on decision expiry,
 * and records the accountable fee payer & collection state.
 */
export function submitInspectionReport(
  deps: InspectionServiceDeps,
  inspectionId: string,
  params: { finding: InspectionFinding; reportNotes: string },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const decisionHours = deps.decisionWindowHours ?? DEFAULT_INSPECTION_DECISION_HOURS;
  const decisionExpiresAt = new Date(now.getTime() + decisionHours * 60 * 60 * 1000).toISOString();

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
    if (insp.status !== 'confirmed_reserved') {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'يجب أن يكون طلب الفحص مؤكداً ومحجوزاً قبل إدخال التقرير.',
      };
    }

    const feePayer = determineInspectionFeePayer(params.finding);
    const listingRow = deps.db.select().from(listings).where(eq(listings.id, insp.listingId)).get();

    const feeCollectionStatus =
      feePayer === 'seller' && listingRow?.serviceMode === 'self'
        ? ('deducted_seller_ledger' as const)
        : ('pending' as const);

    deps.db
      .update(inspectionRequests)
      .set({
        status: 'report_ready',
        finding: params.finding,
        reportNotes: params.reportNotes,
        feePayer,
        feeCollectionStatus,
        reportReceivedAt: nowIso,
        decisionExpiresAt,
        updatedAt: nowIso,
      })
      .where(eq(inspectionRequests.id, insp.id))
      .run();

    deps.sqlite
      .prepare(
        `UPDATE inventory_reservations
         SET expires_at = ?, updated_at = ?
         WHERE inspection_id = ? AND kind = 'inspection_hold' AND status = 'active'`,
      )
      .run(decisionExpiresAt, nowIso, insp.id);

    if (params.finding !== 'material_mismatch') {
      deps.db
        .update(listingVariants)
        .set({ isInspected: true })
        .where(eq(listingVariants.id, insp.variantId))
        .run();

      const allVariants = deps.db
        .select({ id: listingVariants.id, isInspected: listingVariants.isInspected })
        .from(listingVariants)
        .where(eq(listingVariants.listingId, insp.listingId))
        .all();

      const allInspected =
        allVariants.length > 0 &&
        allVariants.every((v) => v.id === insp.variantId || v.isInspected);

      if (allInspected) {
        deps.db
          .update(listings)
          .set({ isInspected: true, updatedAt: nowIso })
          .where(eq(listings.id, insp.listingId))
          .run();
      }
    } else {
      // Prevent uncorrected material mismatch from remaining or returning to public sale
      deps.db
        .update(listings)
        .set({
          moderationStatus: 'pending_review',
          isInspected: false,
          moderationNote: 'عدم مطابقة جوهري في تقرير الفحص — يرجى تصحيح الوصف والقياسات.',
          updatedAt: nowIso,
        })
        .where(eq(listings.id, insp.listingId))
        .run();

      deps.db
        .update(listingVariants)
        .set({ isInspected: false })
        .where(eq(listingVariants.id, insp.variantId))
        .run();

      const existingFee = deps.db
        .select({ id: ledgerEntries.id })
        .from(ledgerEntries)
        .where(eq(ledgerEntries.inspectionId, insp.id))
        .get();
      if (listingRow?.serviceMode === 'self' && !existingFee) {
        deps.db
          .insert(ledgerEntries)
          .values({
            id: `ldg_${crypto.randomUUID()}`,
            sellerId: insp.sellerId,
            inspectionId: insp.id,
            entryType: 'inspection_fee_seller',
            amountAgorot: -insp.feeAgorot,
            eligibleAt: nowIso,
            policySnapshotJson: JSON.stringify({
              rule: 'Q24',
              finding: params.finding,
              feeAgorot: insp.feeAgorot,
            }),
            descriptionAr: 'رسوم فحص محمّلة على البائع بسبب عدم مطابقة جوهرية',
            createdAt: nowIso,
          })
          .run();

        invalidateUnpaidSettlementsForSeller(
          deps.db,
          insp.sellerId,
          nowIso,
          `تحديث الرصيد لخصم رسوم فحص (${insp.id.slice(0, 8)})`,
        );
      }
    }

    const updated = deps.db
      .select()
      .from(inspectionRequests)
      .where(eq(inspectionRequests.id, insp.id))
      .get()!;
    return { ok: true as const, inspection: updated };
  });

  return tx.immediate();
}

/**
 * Records payment of the ₪5 requester inspection fee (owed even if buyer declines).
 */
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

    const convertRes = deps.sqlite
      .prepare(
        `UPDATE inventory_reservations
         SET status = 'converted', updated_at = ?
         WHERE inspection_id = ? AND kind = 'inspection_hold' AND status = 'active'`,
      )
      .run(nowIso, insp.id);

    if (convertRes.changes !== 1) {
      return {
        ok: false as const,
        status: 409 as const,
        error: 'لم يعد حجز الفحص الحصري نشطاً، يرجى التحقق من التوفر.',
      };
    }

    const photo = deps.db
      .select({ thumbKey: listingPhotos.thumbKey })
      .from(listingPhotos)
      .where(eq(listingPhotos.listingId, listing.id))
      .get();

    const unitPriceAgorot = variant.variantPriceAgorot ?? listing.priceAgorot;
    const checkoutExpiresAt = new Date(
      now.getTime() + CHECKOUT_HOLD_MINUTES * 60 * 1000,
    ).toISOString();
    const checkoutSessionId = `chk_${crypto.randomUUID()}`;

    deps.db
      .insert(checkoutSessions)
      .values({
        id: checkoutSessionId,
        buyerId,
        fulfillmentMethod: params.fulfillmentMethod,
        status: 'active',
        itemsSnapshotJson: JSON.stringify([
          {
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
            quantity: 1,
            unitPriceAgorot,
            estimatedValueAgorot: listing.estimatedValueAgorot,
            offerId: null,
            inspectionId: insp.id,
          },
        ]),
        expiresAt: checkoutExpiresAt,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();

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
    .all();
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
