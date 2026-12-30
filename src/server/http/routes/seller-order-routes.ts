import type { Hono } from 'hono';
import { z } from 'zod';
import { cancelOrderSchema } from '../../../shared/contracts/api';
import {
  cancelOrder,
  type CancelActor,
  confirmSellerOrder,
  listSellerOrders,
  markSellerOrderReadyForCourier,
} from '../../services/checkout-service';
import { requireVerifiedPhone, type AppDependencies } from '../context';
import { toSellerOrderDto } from '../dto';

const readyForCourierSchema = z.object({
  pickupPhone: z.string().trim().max(30).optional(),
});

export function registerSellerOrderRoutes(app: Hono, deps: AppDependencies): void {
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

  app.post('/api/seller/orders/:id/ready-for-courier', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const raw = (await c.req.text()) === '' ? {} : await c.req.json().catch(() => null);
    const parsed = readyForCourierSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'بيانات رقم التواصل غير صالحة.' }, 400);
    }
    const res = markSellerOrderReadyForCourier(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      c.req.param('id'),
      parsed.data.pickupPhone,
    );
    if (!res.ok) return c.json({ error: res.error, ...('code' in res ? { code: res.code } : {}) }, res.status);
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
