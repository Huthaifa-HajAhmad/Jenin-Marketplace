import type { Hono } from 'hono';
import { shopDetailsSchema } from '../../../shared/contracts/shop';
import { getShop, saveShop } from '../../services/shop-service';
import { requireStaff, type AppDependencies } from '../context';

export function registerShopRoutes(app: Hono, deps: AppDependencies): void {
  app.get('/api/shop', (c) => c.json(getShop(deps.db, deps.config?.staffWhatsapp)));

  app.put('/api/admin/shop', async (c) => {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response) return staffOrRes;
    if (staffOrRes.role !== 'admin') return c.json({ error: 'بيانات المحل يعدّلها المدير فقط.' }, 403);
    const parsed = shopDetailsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات المحل غير صالحة.' }, 400);
    saveShop(deps.db, staffOrRes.id, parsed.data, (deps.now ?? (() => new Date()))().toISOString());
    return c.json(getShop(deps.db, deps.config?.staffWhatsapp));
  });
}
