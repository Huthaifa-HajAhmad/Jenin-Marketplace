import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { CATEGORY_SPECS, isAllowedCategory, type ModerationStatus } from '../../domain/listings/rules';
import { inspectChatMessage } from '../../domain/messaging/contact-filter';
import { listingPhotos, listingReports, listingVariants, listings, moderationLogs, users } from '../db/schema';

import type { ListingServiceDeps } from './listing-create';
import { enqueueNotificationEvent } from './notification-queue-service';

export function submitMerchantApplication(
  deps: ListingServiceDeps,
  userId: string,
  params: { shopName: string; area: string; proofNote: string },
) {
  if (!inspectChatMessage(params.shopName).allowed || !inspectChatMessage(params.area).allowed) {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'لا يُسمح بوضع أرقام هاتف أو روابط أو وسائل تواصل خارجي في اسم المحل أو المنطقة.',
    };
  }

  const user = deps.db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) {
    return { ok: false as const, status: 404 as const, error: 'المستخدم غير موجود.' };
  }

  deps.db
    .update(users)
    .set({
      shopName: params.shopName,
      area: params.area,
      merchantProofNote: params.proofNote,
      merchantApplicationStatus: user.isApprovedMerchant ? 'approved' : 'pending',
      merchantDecisionNote: null,
    })
    .where(eq(users.id, user.id))
    .run();

  return {
    ok: true as const,
    status: user.isApprovedMerchant ? ('approved' as const) : ('pending' as const),
  };
}

export function moderateListing(
  deps: ListingServiceDeps,
  params: {
    listingId: string;
    reviewerId: string;
    decision: 'approve' | 'reject';
    note?: string;
    markInspected?: boolean;
  },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const runTx = deps.sqlite.transaction(() => {
    const row = deps.db.select().from(listings).where(eq(listings.id, params.listingId)).get();
    if (!row) {
      return { ok: false as const, status: 404 as const, error: 'الإعلان غير موجود.' };
    }

    if (row.serviceMode === 'managed' && params.decision === 'approve') {
      if (!row.managedIntakeAt) {
        return {
          ok: false as const,
          status: 409 as const,
          error: 'إعلانات خدمة خلّيها علينا تتطلب تسجيل الاستلام والفحص المخصص قبل التفعيل.',
        };
      }
      const photoCount = deps.db.select({ id: listingPhotos.id }).from(listingPhotos)
        .where(eq(listingPhotos.listingId, row.id)).all().length;
      const parsedMeasurements = JSON.parse(row.measurementsJson || '{}') as Record<string, unknown>;
      const missingRequired = isAllowedCategory(row.category)
        ? CATEGORY_SPECS[row.category].requiredMeasurements.some((key) => {
            const val = parsedMeasurements[key];
            return typeof val !== 'number' || !Number.isFinite(val) || val <= 0;
          })
        : false;
      if (photoCount < 1 || missingRequired) {
        return {
          ok: false as const,
          status: 409 as const,
          error: 'أضف صورة القطعة والقياسات المطلوبة بالسنتيمتر عبر استلام وفحص «خلّيها علينا» قبل التفعيل.',
        };
      }
    }

    const nextStatus: ModerationStatus = params.decision === 'approve' ? 'active' : 'rejected';
    const statusChanged = row.moderationStatus !== nextStatus;

    deps.db
      .update(listings)
      .set({
        moderationStatus: nextStatus,
        archiveReason: nextStatus === 'active' ? null : row.archiveReason,
        moderationNote: params.note ?? null,
        isInspected: params.markInspected ? true : row.isInspected,
        updatedAt: nowIso,
      })
      .where(eq(listings.id, row.id))
      .run();

    if (params.markInspected) {
      deps.db
        .update(listingVariants)
        .set({ isInspected: true })
        .where(eq(listingVariants.listingId, row.id))
        .run();
    }

    deps.db
      .insert(moderationLogs)
      .values({
        id: `mod_${crypto.randomUUID()}`,
        listingId: row.id,
        reviewerId: params.reviewerId,
        decision: params.decision,
        note: params.note ?? null,
        createdAt: nowIso,
      })
      .run();

    if (statusChanged && row.sellerId !== params.reviewerId) {
      enqueueNotificationEvent(deps.sqlite, {
        recipientUserId: row.sellerId,
        category: row.listingType === 'donation' ? 'donations' : 'orders',
        eventType: 'listing_moderated',
        entityType: 'listing',
        entityId: row.id,
        dedupeKey: `listing_mod:${row.id}:${row.updatedAt}:${nextStatus}`,
        titleAr: nextStatus === 'active' ? 'تمت الموافقة على إعلانك' : 'تم رفض إعلانك',
        bodyAr: nextStatus === 'active'
          ? `أصبح إعلان "${row.titleAr}" منشوراً ومتاحاً للمشترين.`
          : `لم يُنشر إعلان "${row.titleAr}".${params.note ? ` السبب: ${params.note}` : ''}`,
        actionPath: nextStatus === 'active' ? `/items/${row.id}` : `/my-listings?listingId=${row.id}`,
        payload: { listingId: row.id, status: nextStatus },
      }, new Date(nowIso));
    }

    return { ok: true as const, moderationStatus: nextStatus };
  });

  return runTx.immediate();
}

export function decideMerchantApplication(
  deps: ListingServiceDeps,
  params: { targetUserId: string; reviewerId?: string; decision: 'approve' | 'reject'; note?: string },
) {
  const user = deps.db.select().from(users).where(eq(users.id, params.targetUserId)).get();
  if (!user) {
    return { ok: false as const, status: 404 as const, error: 'المستخدم غير موجود.' };
  }
  if (user.merchantApplicationStatus !== 'pending') {
    return { ok: false as const, status: 409 as const, error: 'لا يوجد طلب توثيق محل معلّق لهذا الحساب.' };
  }

  const approved = params.decision === 'approve';
  const note = params.note?.trim() || null;
  deps.db
    .update(users)
    .set({
      isApprovedMerchant: approved,
      merchantApplicationStatus: approved ? 'approved' : 'rejected',
      merchantDecisionNote: approved ? null : note,
    })
    .where(eq(users.id, user.id))
    .run();

  if (user.id !== params.reviewerId) {
    const now = (deps.now ?? (() => new Date()))();
    enqueueNotificationEvent(deps.sqlite, {
      recipientUserId: user.id,
      category: 'security',
      eventType: 'merchant_decision',
      entityType: 'merchant_application',
      entityId: user.id,
      dedupeKey: `merchant_dec:${user.id}:${approved ? 'approved' : 'rejected'}:${now.toISOString()}`,
      titleAr: approved ? 'تمت الموافقة على توثيق محلك' : 'لم يُعتمد طلب توثيق المحل',
      bodyAr: approved
        ? 'يمكنك الآن نشر مخزون المحل بخصم 15% فأكثر من صفحة إضافة قطعة.'
        : `يمكنك تعديل البيانات وإعادة التقديم.${note ? ` السبب: ${note}` : ''}`,
      actionPath: approved ? '/sell' : '/my-listings?applyMerchant=1',
    }, now);
  }

  return { ok: true as const, isApprovedMerchant: approved };
}

export function createListingReport(
  deps: ListingServiceDeps,
  params: { listingId: string; reporterId: string; reason: string; details: string },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const listing = deps.db
    .select({ id: listings.id, moderationStatus: listings.moderationStatus, expiresAt: listings.expiresAt })
    .from(listings)
    .where(eq(listings.id, params.listingId))
    .get();
  if (!listing || listing.moderationStatus !== 'active' || listing.expiresAt <= nowIso) {
    return { ok: false as const, status: 404 as const, error: 'الإعلان غير موجود.' };
  }

  const reportId = `rep_${crypto.randomUUID()}`;
  deps.db
    .insert(listingReports)
    .values({
      id: reportId,
      listingId: listing.id,
      reporterId: params.reporterId,
      reason: params.reason,
      details: params.details,
      status: 'open',
      createdAt: nowIso,
    })
    .run();

  return { ok: true as const, reportId };
}

export function resolveListingReport(
  deps: ListingServiceDeps,
  params: {
    reportId: string;
    reviewerId: string;
    resolution: 'dismissed' | 'action_taken';
    note: string;
    archiveListing?: boolean;
    flagSeller?: boolean;
  },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const runTx = deps.sqlite.transaction(() => {
    const report = deps.db
      .select()
      .from(listingReports)
      .where(eq(listingReports.id, params.reportId))
      .get();
    if (!report) {
      return { ok: false as const, status: 404 as const, error: 'البلاغ غير موجود.' };
    }
    if (report.status !== 'open') {
      return { ok: false as const, status: 409 as const, error: 'تمت معالجة هذا البلاغ مسبقاً.' };
    }

    deps.db
      .update(listingReports)
      .set({
        status: params.resolution,
        resolutionNote: params.note,
        resolvedById: params.reviewerId,
        resolvedAt: nowIso,
      })
      .where(eq(listingReports.id, report.id))
      .run();

    if (params.archiveListing || params.flagSeller) {
      const listing = deps.db
        .select({ id: listings.id, sellerId: listings.sellerId })
        .from(listings)
        .where(eq(listings.id, report.listingId))
        .get();

      if (listing && params.archiveListing) {
        deps.db
          .update(listings)
          .set({
            moderationStatus: 'archived',
            archiveReason: 'admin_report',
            moderationNote: params.note,
            updatedAt: nowIso,
          })
          .where(eq(listings.id, listing.id))
          .run();
      }
      if (listing && params.flagSeller) {
        deps.db
          .update(users)
          .set({ isFlagged: true })
          .where(eq(users.id, listing.sellerId))
          .run();
      }
    }

    return { ok: true as const };
  });

  return runTx.immediate();
}
