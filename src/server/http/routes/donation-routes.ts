import type { Hono } from 'hono';
import { z } from 'zod';
import {
  getAdminDonationSummary,
  getPrivateDonationListingDetail,
  listAvailableDonationListings,
  listMyDonationActivity,
} from '../../services/donation-queries';
import {
  cancelDonationRequest,
  completeDonationHandover,
  createDonationRequest,
  declineDonationRequest,
  releaseDonationReservation,
  selectDonationRecipient,
} from '../../services/donation-service';
import { requireStaff, requireVerifiedPhone, resolveParcelDeliveryFeeAgorot, type AppDependencies } from '../context';

const createRequestSchema = z.object({
  fulfillmentMethod: z.enum(['shop_pickup', 'recipient_paid_delivery']),
  deliveryArea: z.string().trim().max(120, 'اسم المنطقة طويل جداً').optional(),
  deliveryLandmark: z.string().trim().max(200, 'العنوان طويل جداً').optional(),
  deliveryPhone: z.string().trim().max(64, 'رقم الهاتف غير صالح').optional(),
  expectedDeliveryFeeAgorot: z.number().int().min(0).optional(),
  noteAr: z.string().trim().max(500, 'الملاحظة طويلة جداً').optional(),
});

const selectRecipientSchema = z.object({
  donorNoteAr: z.string().trim().max(500, 'الملاحظة طويلة جداً').optional(),
});

const completeHandoverSchema = z.object({
  handoverNoteAr: z.string().trim().max(500, 'ملاحظة التسليم طويلة جداً').optional(),
});

function serviceDeps(deps: AppDependencies) {
  return {
    sqlite: deps.sqlite,
    now: deps.now,
    defaultParcelDeliveryFeeAgorot: resolveParcelDeliveryFeeAgorot(deps),
  };
}

export function registerDonationRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/donations/listings', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const items = listAvailableDonationListings(serviceDeps(deps), userOrRes.id, {
      q: c.req.query('q') ?? undefined,
      category: c.req.query('category') ?? undefined,
      area: c.req.query('area') ?? undefined,
      size: c.req.query('size') ?? undefined,
    });
    return c.json({ items });
  });

  app.get('/api/donations/listings/:listingId', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const item = getPrivateDonationListingDetail(
      serviceDeps(deps),
      userOrRes.id,
      c.req.param('listingId'),
    );
    if (!item) {
      return c.json({ error: 'إعلان التبرع غير متاح أو تم حجزه.' }, 404);
    }
    return c.json({ item });
  });

  app.post('/api/donations/listings/:listingId/requests', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = createRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات طلب التبرع غير صالحة.' }, 400);
    }

    const res = createDonationRequest(
      serviceDeps(deps),
      userOrRes.id,
      c.req.param('listingId'),
      parsed.data,
    );
    if (!res.ok) {
      return c.json(
        {
          error: res.error,
          ...(res.code ? { code: res.code } : {}),
          ...(res.matchedCategory ? { matchedCategory: res.matchedCategory } : {}),
        },
        res.status,
      );
    }
    return c.json(res, 201);
  });

  app.get('/api/donations/mine', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const data = listMyDonationActivity(serviceDeps(deps), userOrRes.id);
    return c.json(data);
  });

  app.post('/api/donations/requests/:requestId/select', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => ({}));
    const parsed = selectRecipientSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات الاختيار غير صالحة.' }, 400);
    }

    const res = selectDonationRecipient(
      serviceDeps(deps),
      userOrRes.id,
      c.req.param('requestId'),
      parsed.data,
    );
    if (!res.ok) {
      return c.json(
        {
          error: res.error,
          ...(res.code ? { code: res.code } : {}),
          ...(res.matchedCategory ? { matchedCategory: res.matchedCategory } : {}),
        },
        res.status,
      );
    }
    return c.json(res);
  });

  app.post('/api/donations/requests/:requestId/decline', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = declineDonationRequest(serviceDeps(deps), userOrRes.id, c.req.param('requestId'));
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/donations/requests/:requestId/release', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = releaseDonationReservation(
      serviceDeps(deps),
      userOrRes.id,
      c.req.param('requestId'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/donations/requests/:requestId/cancel', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = cancelDonationRequest(serviceDeps(deps), userOrRes.id, c.req.param('requestId'));
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/donations/requests/:requestId/complete', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => ({}));
    const parsed = completeHandoverSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات التسليم غير صالحة.' }, 400);
    }

    const res = completeDonationHandover(
      serviceDeps(deps),
      userOrRes.id,
      userOrRes.role,
      c.req.param('requestId'),
      parsed.data,
    );
    if (!res.ok) {
      return c.json(
        {
          error: res.error,
          ...(res.code ? { code: res.code } : {}),
          ...(res.matchedCategory ? { matchedCategory: res.matchedCategory } : {}),
        },
        res.status,
      );
    }
    return c.json(res);
  });

  app.get('/api/admin/donations/summary', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    return c.json({ summary: getAdminDonationSummary(serviceDeps(deps)) });
  });

  app.get('/api/admin/donations/deliveries', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    const rows = deps.sqlite
      .prepare(
        `SELECT dr.id, dr.listing_id AS listingId, l.title_ar AS listingTitleAr,
                dr.status, dr.delivery_fee_agorot AS deliveryFeeAgorot,
                dr.delivery_area AS deliveryArea, dr.delivery_landmark AS deliveryLandmark,
                dr.delivery_phone AS deliveryPhone, r.alias_name AS requesterAlias,
                d.alias_name AS donorAlias, dr.reserved_at AS reservedAt, dr.completed_at AS completedAt
         FROM donation_requests dr
         JOIN listings l ON l.id = dr.listing_id
         JOIN users r ON r.id = dr.requester_id
         JOIN users d ON d.id = dr.donor_id
         WHERE dr.fulfillment_method = 'recipient_paid_delivery' AND dr.status IN ('selected', 'completed')
         ORDER BY dr.updated_at DESC`,
      )
      .all();
    return c.json({ items: rows });
  });
}
