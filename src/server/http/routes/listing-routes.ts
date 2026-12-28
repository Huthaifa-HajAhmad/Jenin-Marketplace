import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { parseShekelsToAgorot } from '../../../shared/arabic/normalize';
import {
  catalogSortSchema,
  createListingSchema,
  listingReportSchema,
  outsideSaleSchema,
  renewListingSchema,
  updateListingSchema,
} from '../../../shared/contracts/api';
import { listingPhotos } from '../../db/schema';
import {
  ImageValidationError,
  MAX_UPLOAD_BYTES,
  processGarmentPhoto,
} from '../../services/image-processor';
import { recordOutsideSale, renewSellerListing } from '../../services/inventory-service';
import { getPublicListingById, searchPublicListings } from '../../services/listing-search';
import {
  archiveSellerListing,
  createListingReport,
  createSellerListing,
  listSellerOwnListings,
  updateSellerListing,
} from '../../services/listing-service';
import { recordRateLimitHit } from '../../services/rate-limit';
import {
  getAuthenticatedUser,
  isVerifiedAccount,
  requireVerifiedPhone,
  type AppDependencies,
} from '../context';

export function registerListingRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/listings', (c) => {
    const q = c.req.query('q');
    const sellerId = c.req.query('sellerId');
    const category = c.req.query('category');
    const sellerChannel = c.req.query('sellerChannel') as 'all' | 'personal' | 'merchant' | undefined;
    const listingType = c.req.query('listingType') as 'all' | 'sale' | 'donation' | undefined;
    const condition = c.req.query('condition');
    const area = c.req.query('area');
    const minPriceRaw = c.req.query('minPrice');
    const maxPriceRaw = c.req.query('maxPrice');
    const minDiscountRaw = c.req.query('minDiscountPct');
    const inspectedOnly = c.req.query('inspectedOnly') === 'true';
    const negotiableOnly = c.req.query('negotiableOnly') === 'true';
    const sortRaw = c.req.query('sort');
    const sortParsed = sortRaw ? catalogSortSchema.safeParse(sortRaw) : { success: true as const, data: 'newest' as const };
    if (!sortParsed.success) {
      return c.json({ error: 'خيار الترتيب غير صالح.' }, 400);
    }
    const limit = Number(c.req.query('limit') ?? 40);
    const offset = Number(c.req.query('offset') ?? 0);

    const minPriceAgorot = minPriceRaw ? (parseShekelsToAgorot(minPriceRaw) ?? undefined) : undefined;
    const maxPriceAgorot = maxPriceRaw ? (parseShekelsToAgorot(maxPriceRaw) ?? undefined) : undefined;
    const minDiscountPct = minDiscountRaw ? Number(minDiscountRaw) : undefined;

    const now = (deps.now ?? (() => new Date()))();
    if (listingType === 'donation') {
      c.header('Cache-Control', 'private, no-store');
      const user = requireVerifiedPhone(c, deps);
      if (user instanceof Response) return user;
    }
    const viewer = listingType === 'all' ? getAuthenticatedUser(c, deps) : null;
    const isVerifiedViewer = Boolean(viewer && isVerifiedAccount(deps.sqlite, viewer) && viewer.isAdultConfirmed);
    if (listingType === 'all' && isVerifiedViewer) {
      c.header('Cache-Control', 'private, no-store');
    }
    const result = searchPublicListings(
      deps.sqlite,
      {
        q,
        sellerId: sellerId || undefined,
        category,
        sellerChannel,
        listingType:
          listingType === 'donation'
            ? 'donation'
            : listingType === 'all' && isVerifiedViewer
              ? 'all'
              : 'sale',
        condition,
        area,
        minPriceAgorot,
        maxPriceAgorot,
        inspectedOnly,
        negotiableOnly,
        minDiscountPct: Number.isFinite(minDiscountPct) ? minDiscountPct : undefined,
        sort: sortParsed.data,
        limit: Number.isFinite(limit) ? limit : 40,
        offset: Number.isFinite(offset) ? offset : 0,
      },
      now,
    );

    return c.json(result);
  });

  app.get('/api/listings/:id', (c) => {
    const user = getAuthenticatedUser(c, deps);
    const now = (deps.now ?? (() => new Date()))();
    const listing = getPublicListingById(
      deps.sqlite,
      c.req.param('id'),
      user && isVerifiedAccount(deps.sqlite, user) && user.isAdultConfirmed ? { userId: user.id, role: user.role } : null,
      now,
    );
    if (!listing) {
      return c.json({ error: 'القطعة غير موجودة أو غير منشورة حالياً.' }, 404);
    }
    if (listing.listingType === 'donation') c.header('Cache-Control', 'private, no-store');
    return c.json({ listing });
  });

  app.post('/api/uploads/garment-photo', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const nowMs = (deps.now ?? (() => new Date()))().getTime();
    if (!recordRateLimitHit(deps.sqlite, `upload:${userOrRes.id}`, nowMs, 60 * 60 * 1000, 40)) {
      return c.json({ error: 'تم تجاوز الحد المسموح لرفع الصور مؤقتاً. انتظر قليلاً ثم أعد المحاولة.' }, 429);
    }

    const body = await c.req.parseBody().catch(() => null);
    const candidate = body?.['file'] ?? body?.['photo'];
    if (
      !candidate ||
      typeof candidate !== 'object' ||
      !('arrayBuffer' in candidate) ||
      typeof candidate.arrayBuffer !== 'function'
    ) {
      return c.json({ error: 'يرجى إرفاق ملف صورة صالح.' }, 400);
    }

    if (
      'size' in candidate &&
      typeof candidate.size === 'number' &&
      candidate.size > MAX_UPLOAD_BYTES
    ) {
      return c.json({ error: 'حجم الصورة يتجاوز الحد الأقصى المسموح (8 ميجابايت).' }, 413);
    }

    const inputBuffer = Buffer.from(await candidate.arrayBuffer());

    let processed;
    try {
      processed = await processGarmentPhoto(inputBuffer);
    } catch (err) {
      if (err instanceof ImageValidationError) {
        return c.json({ error: err.message }, 400);
      }
      throw err;
    }

    const photoId = `pho_${crypto.randomUUID()}`;
    const displayKey = `${photoId}-display.webp`;
    const thumbKey = `${photoId}-thumb.webp`;

    await deps.imageStorage.put(displayKey, processed.displayBuffer, processed.contentType);
    await deps.imageStorage.put(thumbKey, processed.thumbBuffer, processed.contentType);

    const nowIso = (deps.now ?? (() => new Date()))().toISOString();
    deps.db
      .insert(listingPhotos)
      .values({
        id: photoId,
        uploaderId: userOrRes.id,
        listingId: null,
        displayKey,
        thumbKey,
        width: processed.width,
        height: processed.height,
        sortOrder: 0,
        createdAt: nowIso,
      })
      .run();

    return c.json(
      {
        photoId,
        displayUrl: `/uploads/${displayKey}`,
        thumbUrl: `/uploads/${thumbKey}`,
        width: processed.width,
        height: processed.height,
      },
      201,
    );
  });

  app.post('/api/seller/listings', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = createListingSchema.safeParse(raw);
    if (!parsed.success) {
      const errors = parsed.error.issues.map((i) => i.message);
      return c.json({ error: errors[0] ?? 'بيانات الإعلان غير صالحة.', errors }, 400);
    }

    const result = createSellerListing(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      parsed.data,
    );
    if (!result.ok) {
      return c.json({ error: result.errors[0], errors: result.errors }, result.status);
    }

    return c.json(
      {
        listing: result.listing,
        moderationStatus: result.moderationStatus,
        pricingSummary: result.pricingSummary,
      },
      201,
    );
  });

  app.get('/api/seller/listings', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const items = listSellerOwnListings(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
    );
    return c.json({ items });
  });

  app.post('/api/listings/:id/report', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = listingReportSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات البلاغ غير صالحة.' }, 400);
    }

    const res = createListingReport(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      {
        listingId: c.req.param('id'),
        reporterId: userOrRes.id,
        reason: parsed.data.reason,
        details: parsed.data.details,
      },
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ reportId: res.reportId }, 201);
  });

  app.post('/api/seller/variants/:variantId/outside-sale', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => ({}));
    const parsed = outsideSaleSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'كمية غير صالحة.' }, 400);
    }

    const res = recordOutsideSale(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('variantId'),
      parsed.data.quantity,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/seller/listings/:id/renew', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = renewListingSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'يجب تأكيد توفر القطعة.' }, 400);
    }

    const res = renewSellerListing(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('id'),
      parsed.data.confirmStockAvailable,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.patch('/api/seller/listings/:id', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = updateListingSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات التعديل غير صالحة.' }, 400);
    }

    const res = updateSellerListing(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ listing: res.listing });
  });

  app.post('/api/seller/listings/:id/archive', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = archiveSellerListing(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('id'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });
}
