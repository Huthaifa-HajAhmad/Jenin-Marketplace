import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { DEFAULT_INSPECTION_DECISION_HOURS, determineInspectionFeePayer, type InspectionFinding } from '../../domain/inventory/rules';
import { OPTIONAL_INSPECTION_FEE_AGOROT } from '../../domain/pricing/fees';
import type { CashCollectionProvider } from '../adapters/cash-collection';
import type { PilotPaymentsMode } from '../settings';
import type { AppDb } from '../db/connection';
import { inspectionRequests, inventoryReservations, ledgerEntries, listingVariants, listings } from '../db/schema';
import { expireStaleHolds, getVariantAvailability } from './inventory-service';
import { enqueueNotificationEvent } from './notification-queue-service';
import { invalidateUnpaidSettlementsForSeller } from './settlement-service';


export const DEFAULT_INSPECTION_COMPLETION_HOURS = 72;

export interface InspectionServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  cashProvider?: CashCollectionProvider;
  now?: () => Date;
  decisionWindowHours?: number;
  inspectionCompletionHours?: number;
  defaultParcelDeliveryFeeAgorot?: number;
  pilotPayments?: PilotPaymentsMode;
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
  enqueueNotificationEvent(deps.sqlite, {
    recipientUserId: listing.sellerId,
    category: 'orders',
    eventType: 'inspection_update',
    entityType: 'inspection',
    entityId: id,
    dedupeKey: `insp_req:${id}`,
    titleAr: 'طلب فحص مسبق جديد',
    bodyAr: `طلب مشترٍ فحص "${listing.titleAr}" قبل الشراء. أكّد الطلب لحجز القطعة.`,
    actionPath: `/my-listings?inspectionId=${id}`,
  }, now);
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
    enqueueNotificationEvent(deps.sqlite, {
      recipientUserId: insp.requesterId,
      category: 'orders',
      eventType: 'inspection_update',
      entityType: 'inspection',
      entityId: insp.id,
      dedupeKey: `insp_conf:${insp.id}`,
      titleAr: 'أكّد البائع طلب الفحص',
      bodyAr: 'تم حجز القطعة لإجراء الفحص في المحل. سنرسل لك التقرير فور الانتهاء.',
      actionPath: `/orders?inspectionId=${insp.id}`,
    }, now);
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
    enqueueNotificationEvent(deps.sqlite, {
      recipientUserId: insp.requesterId,
      category: 'orders',
      eventType: 'inspection_update',
      entityType: 'inspection',
      entityId: insp.id,
      dedupeKey: `insp_rep:${insp.id}:buyer`,
      titleAr: 'تقرير الفحص جاهز لقرارك',
      bodyAr: 'افتح صفحة طلباتي للاطلاع على نتيجة الفحص واختيار المتابعة أو التراجع.',
      actionPath: `/orders?inspectionId=${insp.id}`,
    }, now);
    if (params.finding === 'material_mismatch') {
      enqueueNotificationEvent(deps.sqlite, {
        recipientUserId: insp.sellerId,
        category: 'orders',
        eventType: 'inspection_update',
        entityType: 'inspection',
        entityId: insp.id,
        dedupeKey: `insp_rep:${insp.id}:seller`,
        titleAr: 'ملاحظة عدم مطابقة في تقرير الفحص',
        bodyAr: 'أظهر الفحص اختلافاً جوهرياً عن الوصف، وأُحيل الإعلان للمراجعة.',
        actionPath: `/my-listings?listingId=${insp.listingId}`,
      }, now);
    }
    return { ok: true as const, inspection: updated };
  });

  return tx.immediate();
}

/**
 * Records payment of the ₪5 requester inspection fee (owed even if buyer declines).
 */
