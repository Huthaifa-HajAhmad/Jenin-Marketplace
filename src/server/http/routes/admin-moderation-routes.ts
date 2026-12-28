import type { Hono } from 'hono';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { CATEGORY_SPECS, isAllowedCategory } from '../../../domain/listings/rules';
import { merchantDecisionSchema, moderationDecisionSchema, reportResolveSchema, submitInspectionReportSchema } from '../../../shared/contracts/api';
import { listingPhotos, listingReports, listings, users } from '../../db/schema';
import { searchBuyersForAdmin } from '../../services/admin-buyer-search';
import { listAdminInspections, submitInspectionReport } from '../../services/inspection-service';
import { archiveExpiredListings } from '../../services/inventory-service';
import { decideMerchantApplication, moderateListing, resolveListingReport } from '../../services/listing-service';
import { requireStaff, type AppDependencies } from '../context';
import { ALLOWED_MODERATION_STATUSES } from './admin-helpers';

function loadListingPhotoMeta(db: AppDependencies['db'], listingIds: string[]) {
  const uniqueIds = [...new Set(listingIds)];
  const thumbs = new Map<string, string>();
  const counts = new Map<string, number>();
  if (uniqueIds.length === 0) return { thumbs, counts };
  const photos = db
    .select({ listingId: listingPhotos.listingId, thumbKey: listingPhotos.thumbKey })
    .from(listingPhotos)
    .where(inArray(listingPhotos.listingId, uniqueIds))
    .orderBy(asc(listingPhotos.sortOrder), asc(listingPhotos.createdAt))
    .all();
  for (const p of photos) {
    if (!p.listingId) continue;
    counts.set(p.listingId, (counts.get(p.listingId) ?? 0) + 1);
    if (!thumbs.has(p.listingId)) thumbs.set(p.listingId, `/uploads/${p.thumbKey}`);
  }
  return { thumbs, counts };
}

export function registerAdminModerationRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/admin/moderation/listings', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    archiveExpiredListings(deps.sqlite, (deps.now ?? (() => new Date()))().toISOString());

    const statusParam = c.req.query('status') || 'pending_review';
    const statusFilter = ALLOWED_MODERATION_STATUSES.has(
      statusParam as 'pending_review' | 'active' | 'rejected' | 'archived',
    )
      ? (statusParam as 'pending_review' | 'active' | 'rejected' | 'archived')
      : 'pending_review';

    const rows = deps.db
      .select({
        id: listings.id,
        titleAr: listings.titleAr,
        category: listings.category,
        sellerChannel: listings.sellerChannel,
        listingType: listings.listingType,
        serviceMode: listings.serviceMode,
        priceAgorot: listings.priceAgorot,
        regularPriceAgorot: listings.regularPriceAgorot,
        discountPct: listings.discountPct,
        area: listings.area,
        moderationStatus: listings.moderationStatus,
        archiveReason: listings.archiveReason,
        managedIntakeAt: listings.managedIntakeAt,
        measurementsJson: listings.measurementsJson,
        createdAt: listings.createdAt,
        sellerAlias: users.aliasName,
        shopName: users.shopName,
        isApprovedMerchant: users.isApprovedMerchant,
      })
      .from(listings)
      .innerJoin(users, eq(listings.sellerId, users.id))
      .where(eq(listings.moderationStatus, statusFilter))
      .orderBy(desc(listings.createdAt))
      .all();

    const meta = loadListingPhotoMeta(deps.db, rows.map((r) => r.id));
    return c.json({
      items: rows.map(({ measurementsJson, ...row }) => {
        const parsed = (() => {
          try { return JSON.parse(measurementsJson || '{}') as Record<string, unknown>; } catch { return {}; }
        })();
        const missingMeasurements = row.serviceMode === 'managed' && isAllowedCategory(row.category)
          ? CATEGORY_SPECS[row.category].requiredMeasurements.filter((k) => typeof parsed[k] !== 'number' || !Number.isFinite(parsed[k] as number) || (parsed[k] as number) <= 0)
          : [];
        return {
          ...row,
          thumbUrl: meta.thumbs.get(row.id) ?? null,
          photoCount: meta.counts.get(row.id) ?? 0,
          missingMeasurements,
        };
      }),
    });
  });

  app.post('/api/admin/moderation/listings/:id/decision', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = moderationDecisionSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'قرار غير صالح.' }, 400);
    }

    const res = moderateListing(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      {
        listingId: c.req.param('id'),
        reviewerId: staffOrRes.id,
        decision: parsed.data.decision,
        note: parsed.data.note,
        markInspected: parsed.data.markInspected,
      },
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ moderationStatus: res.moderationStatus });
  });

  app.get('/api/admin/merchants', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const rows = deps.db
      .select({
        id: users.id,
        aliasName: users.aliasName,
        shopName: users.shopName,
        area: users.area,
        merchantProofNote: users.merchantProofNote,
        merchantApplicationStatus: users.merchantApplicationStatus,
        isApprovedMerchant: users.isApprovedMerchant,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.merchantApplicationStatus, 'pending'))
      .all();

    return c.json({ items: rows });
  });

  app.post('/api/admin/merchants/:userId/decision', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = merchantDecisionSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'قرار غير صالح.' }, 400);
    }

    const res = decideMerchantApplication(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      { targetUserId: c.req.param('userId'), reviewerId: staffOrRes.id, decision: parsed.data.decision, note: parsed.data.note },
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ isApprovedMerchant: res.isApprovedMerchant });
  });

  app.get('/api/admin/reports', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const rows = deps.db
      .select({
        id: listingReports.id,
        listingId: listingReports.listingId,
        listingTitle: listings.titleAr,
        reason: listingReports.reason,
        details: listingReports.details,
        status: listingReports.status,
        createdAt: listingReports.createdAt,
      })
      .from(listingReports)
      .innerJoin(listings, eq(listingReports.listingId, listings.id))
      .orderBy(desc(listingReports.createdAt))
      .all();

    const meta = loadListingPhotoMeta(deps.db, rows.map((r) => r.listingId));
    return c.json({ items: rows.map((r) => ({ ...r, thumbUrl: meta.thumbs.get(r.listingId) ?? null })) });
  });

  app.post('/api/admin/reports/:id/resolve', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = reportResolveSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات القرار غير صالحة.' }, 400);
    }

    const res = resolveListingReport(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      {
        reportId: c.req.param('id'),
        reviewerId: staffOrRes.id,
        resolution: parsed.data.resolution,
        note: parsed.data.note,
        archiveListing: parsed.data.archiveListing,
        flagSeller: parsed.data.flagSeller,
      },
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ ok: true });
  });

  app.get('/api/admin/inspections', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    const items = listAdminInspections({ db: deps.db, sqlite: deps.sqlite, now: deps.now });
    const meta = loadListingPhotoMeta(deps.db, items.map((r) => r.listingId));
    return c.json({ items: items.map((r) => ({ ...r, thumbUrl: meta.thumbs.get(r.listingId) ?? null })) });
  });

  app.post('/api/admin/inspections/:id/report', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = submitInspectionReportSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات التقرير غير صالحة.' }, 400);
    }

    const res = submitInspectionReport(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        decisionWindowHours: deps.config?.inspectionDecisionHours,
      },
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ inspection: res.inspection });
  });

  app.get('/api/admin/buyers/search', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const query = c.req.query('q') ?? '';
    const items = searchBuyersForAdmin(deps.sqlite, query);
    return c.json({ items });
  });
}
