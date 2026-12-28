import type { Hono } from 'hono';
import { DEFAULT_PARCEL_DELIVERY_FEE_AGOROT } from '../../../domain/orders/consolidation';
import {
  addToCartSchema,
  cancelOrderSchema,
  createOfferSchema,
  decideInspectionSchema,
  requestInspectionSchema,
  respondOfferSchema,
  sendMessageSchema,
  startCheckoutSchema,
} from '../../../shared/contracts/api';
import { submitCheckoutSchema } from '../../../shared/contracts/shop';
import { getBuyerFulfillmentRestriction } from '../../services/checkout-helpers';
import {
  addToCart,
  cancelCheckoutSession,
  cancelOrder,
  type CancelActor,
  confirmSellerOrder,
  getCartGroupedBySeller,
  listBuyerOrders,
  listSellerOrders,
  removeCartItem,
  startCheckout,
  submitCheckout,
} from '../../services/checkout-service';
import {
  confirmInspectionRequest,
  decideInspection,
  listUserInspections,
  requestInspection,
} from '../../services/inspection-service';
import {
  createOffer,
  getThreadMessages,
  listUserOffers,
  listUserThreads,
  respondToOffer,
  sendThreadMessage,
} from '../../services/messaging-offers-service';
import { orderItems } from '../../db/schema';
import { inArray } from 'drizzle-orm';
import { markThreadRead } from '../../services/thread-read';
import { requireVerifiedPhone, type AppDependencies } from '../context';
import { toBuyerOrderDto, toSellerOrderDto } from '../dto';

export function registerCommerceRoutes(app: Hono, deps: AppDependencies): void {
  // --- Buyer-requested ₪5 inspection & exclusive reservation ---
  app.post('/api/listings/:id/inspections/request', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = requestInspectionSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'اختر المقاس المطلوب فحصه.' }, 400);
    }

    const res = requestInspection(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        decisionWindowHours: deps.config?.inspectionDecisionHours,
        inspectionCompletionHours: deps.config?.inspectionCompletionHours,
      },
      userOrRes.id,
      c.req.param('id'),
      parsed.data.variantId,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ inspection: res.inspection }, 201);
  });

  app.get('/api/inspections/mine', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const items = listUserInspections(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      'buyer',
    );
    return c.json({ items });
  });

  app.get('/api/seller/inspections', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const items = listUserInspections(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      'seller',
    );
    return c.json({ items });
  });

  app.post('/api/seller/inspections/:id/confirm', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = confirmInspectionRequest(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        inspectionCompletionHours: deps.config?.inspectionCompletionHours,
      },
      userOrRes.id,
      c.req.param('id'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ inspection: res.inspection });
  });

  app.post('/api/inspections/:id/decide', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = decideInspectionSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'القرار غير صالح.' }, 400);
    }

    const res = decideInspection(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now, pilotPayments: deps.config?.pilotPayments },
      userOrRes.id,
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  // --- Restricted chat & 24h offers ---
  app.post('/api/listings/:id/messages', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = sendMessageSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'نص الرسالة غير صالح.' }, 400);
    }

    const res = sendThreadMessage(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) {
      return c.json(
        { error: res.error, blockedCategory: res.blockedCategory },
        res.status,
      );
    }
    return c.json({ threadId: res.threadId, message: res.message }, 201);
  });

  app.get('/api/threads', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const listingId = c.req.query('listingId') || undefined;
    const items = listUserThreads(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      listingId,
    );
    return c.json({ items });
  });

  app.get('/api/threads/:threadId/messages', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = getThreadMessages(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      userOrRes.role,
      c.req.param('threadId'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ thread: res.thread, messages: res.messages });
  });

  app.post('/api/threads/:threadId/read', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const now = (deps.now ?? (() => new Date()))();
    return c.json(markThreadRead(deps.sqlite, userOrRes.id, c.req.param('threadId'), now));
  });

  app.post('/api/listings/:id/offers', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = createOfferSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات العرض غير صالحة.' }, 400);
    }

    const res = createOffer(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        acceptedOfferCheckoutHours: deps.config?.acceptedOfferCheckoutHours,
      },
      userOrRes.id,
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ offer: res.offer, noteAr: res.noteAr }, 201);
  });

  app.get('/api/offers/mine', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const items = listUserOffers({ db: deps.db, sqlite: deps.sqlite, now: deps.now }, userOrRes.id);
    return c.json({ items });
  });

  app.post('/api/offers/:id/respond', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = respondOfferSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'الرد غير صالح.' }, 400);
    }

    const res = respondToOffer(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        acceptedOfferCheckoutHours: deps.config?.acceptedOfferCheckoutHours,
      },
      userOrRes.id,
      c.req.param('id'),
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ offer: res.offer });
  });

  // --- Cart, 10-min checkout holds & multi-seller orders ---
  app.get('/api/cart', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    return c.json(
      getCartGroupedBySeller(
        {
          db: deps.db,
          sqlite: deps.sqlite,
          now: deps.now,
          defaultParcelDeliveryFeeAgorot: deps.config?.defaultParcelDeliveryFeeAgorot,
          pilotPayments: deps.config?.pilotPayments,
        },
        userOrRes.id,
        c.req.query('session'),
      ),
    );
  });

  app.post('/api/cart/items', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = addToCartSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات السلة غير صالحة.' }, 400);
    }

    const res = addToCart(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ cartItemId: res.cartItemId, cancelledCheckoutSessionIds: res.cancelledCheckoutSessionIds, restoredInspectionIds: res.restoredInspectionIds }, 201);
  });

  app.delete('/api/cart/items/:id', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const res = removeCartItem({ db: deps.db, sqlite: deps.sqlite, now: deps.now }, userOrRes.id, c.req.param('id'));
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ ok: true, cancelledCheckoutSessionIds: res.cancelledCheckoutSessionIds, restoredInspectionIds: res.restoredInspectionIds });
  });

  app.post('/api/checkout/start', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => ({}));
    const parsed = startCheckoutSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات الدفع غير صالحة.' }, 400);
    }

    const res = startCheckout(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        pilotPayments: deps.config?.pilotPayments,
      },
      userOrRes.id,
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error, ...('code' in res ? { code: res.code } : {}) }, res.status);
    return c.json(res, 201);
  });

  app.post('/api/checkout/:id/cancel', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const res = cancelCheckoutSession(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('id'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/checkout/:id/submit', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    // A shop pickup has nothing to add, so it may arrive without a body. A broken body is still refused.
    const raw = (await c.req.text()) === '' ? {} : await c.req.json().catch(() => null);
    const parsed = submitCheckoutSchema.safeParse(raw);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'عنوان التوصيل غير صالح.' }, 400);

    const res = submitCheckout(
      {
        db: deps.db,
        sqlite: deps.sqlite,
        now: deps.now,
        defaultParcelDeliveryFeeAgorot: deps.config?.defaultParcelDeliveryFeeAgorot,
        returnWindowHours: deps.config?.returnWindowHours,
        merchantReturnWindowHours: deps.config?.merchantReturnWindowHours,
        pilotPayments: deps.config?.pilotPayments,
      },
      userOrRes.id,
      c.req.param('id'),
      parsed.data.delivery,
    );
    if (!res.ok) return c.json({ error: res.error, ...('code' in res ? { code: res.code } : {}) }, res.status);

    const orderIds = res.orders.map((o) => o.id);
    const items =
      orderIds.length > 0
        ? deps.db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)).all()
        : [];
    return c.json(
      {
        checkoutGroupId: res.checkoutGroupId,
        orders: res.orders.map((o) =>
          toBuyerOrderDto(
            o,
            items.filter((it) => it.orderId === o.id),
          ),
        ),
      },
      201,
    );
  });

  app.get('/api/orders/buyer', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const rows = listBuyerOrders({ db: deps.db, sqlite: deps.sqlite, now: deps.now }, userOrRes.id);
    return c.json({
      items: rows.map((o) => toBuyerOrderDto(o, o.items)),
      defaultParcelDeliveryFeeAgorot:
        deps.config?.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_DELIVERY_FEE_AGOROT,
      buyerFulfillmentRestriction: getBuyerFulfillmentRestriction(
        { db: deps.db, sqlite: deps.sqlite, now: deps.now, pilotPayments: deps.config?.pilotPayments },
        userOrRes.id,
      ),
    });
  });

  app.get('/api/orders/seller', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const rows = listSellerOrders({ db: deps.db, sqlite: deps.sqlite, now: deps.now }, userOrRes.id);
    return c.json({
      items: rows.map((o) => toSellerOrderDto(o, o.items)),
    });
  });

  app.post('/api/seller/orders/:id/confirm', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const res = confirmSellerOrder(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('id'),
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  const cancelFor = (actor: CancelActor, orderId: string, reason: string) =>
    cancelOrder({ db: deps.db, sqlite: deps.sqlite, now: deps.now }, actor, orderId, reason);

  /** The buyer owes nobody a reason, so none is asked. */
  app.post('/api/orders/:id/cancel', (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const res = cancelFor({ ...userOrRes, mustBeBuyer: true }, c.req.param('id'), 'ألغاه المشتري');
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });

  app.post('/api/seller/orders/:id/cancel', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = cancelOrderSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'يرجى توضيح سبب الإلغاء.' }, 400);
    }

    const res = cancelFor(userOrRes, c.req.param('id'), parsed.data.reason);
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json(res);
  });
}
