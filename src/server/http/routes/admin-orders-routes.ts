import type { Hono } from 'hono';
import { adminOrdersQuerySchema, closeOrderSchema } from '../../../shared/contracts/api';
import { listAdminOrders } from '../../services/admin-orders';
import { listCourierCash, recordCourierRemittance } from '../../services/courier-cash';
import { closeOrderByStaff } from '../../services/order-closing';
import { requireStaff, type AppDependencies } from '../context';
import { toAdminOrderDto } from '../dto';

export function registerAdminOrdersRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/admin/orders', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const query = adminOrdersQuerySchema.safeParse(c.req.query());
    if (!query.success) return c.json({ error: 'صفحة الطلبات المطلوبة غير صالحة.' }, 400);

    const { rows, total } = listAdminOrders(deps, query.data);
    return c.json({
      total,
      items: rows.map((order) => ({
        ...toAdminOrderDto(order, order.items),
        buyerAlias: order.buyerAlias,
        sellerDisplayName: order.sellerDisplayName,
        buyerPhone: order.buyerPhone,
        isParcelIncomplete: order.isParcelIncomplete,
        delivery: order.delivery,
        collectionExpiresAt: order.collectionExpiresAt,
        hasBlockingDisputeCase: order.hasBlockingDisputeCase,
      })),
    });
  });

  app.post('/api/admin/orders/:id/close', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;

    const parsed = closeOrderSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'اختر سبب إغلاق الطلب.' }, 400);

    const res = closeOrderByStaff(deps, staffOrRes, c.req.param('id'), parsed.data.cause);
    return res.ok ? c.json(res) : c.json({ error: res.error }, res.status);
  });

  app.get('/api/admin/courier-cash', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    return c.json({ items: listCourierCash(deps.sqlite) });
  });

  app.post('/api/admin/orders/:id/courier-remittance', (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    const res = recordCourierRemittance(deps, staffOrRes.id, c.req.param('id'));
    return res.ok ? c.json(res) : c.json({ error: res.error }, res.status);
  });
}
