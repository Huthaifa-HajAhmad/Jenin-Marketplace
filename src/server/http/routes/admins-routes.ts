import type { Context, Hono } from 'hono';
import { addAdminSchema } from '../../../shared/contracts/admins';
import { resetAdminPassword } from '../../services/admin-password';
import { addAdmin, listAdmins, removeAdmin } from '../../services/admins';
import { requireStaff, type AppDependencies } from '../context';

/** Admins manage the list of admins. Staff cannot see or change it. */
export function registerAdminsRoutes(app: Hono, deps: AppDependencies): void {
  function requireAdmin(c: Context) {
    const staffOrRes = requireStaff(c, deps);
    if (staffOrRes instanceof Response || staffOrRes.role === 'admin') return staffOrRes;
    return c.json({ error: 'قائمة المديرين للمدير فقط.' }, 403);
  }
  const adminsFor = (viewerId: string) => ({ items: listAdmins(deps.sqlite, viewerId, deps.config?.adminPhone) });

  app.get('/api/admin/admins', (c) => {
    const admin = requireAdmin(c);
    if (admin instanceof Response) return admin;
    return c.json(adminsFor(admin.id));
  });

  app.post('/api/admin/admins', async (c) => {
    const admin = requireAdmin(c);
    if (admin instanceof Response) return admin;
    const parsed = addAdminSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]!.message }, 400);
    const nowIso = (deps.now ?? (() => new Date()))().toISOString();
    if (!addAdmin(deps.sqlite, parsed.data, nowIso)) return c.json({ error: 'صاحب هذا الرقم مدير من قبل.' }, 409);
    return c.json(adminsFor(admin.id), 201);
  });

  app.delete('/api/admin/admins/:id/password', (c) => {
    const admin = requireAdmin(c);
    if (admin instanceof Response) return admin;
    const target = adminsFor(admin.id).items.find((item) => item.id === c.req.param('id'));
    if (!target) return c.json({ error: 'لم نجد هذا المدير.' }, 404);
    if (target.isYou) return c.json({ error: 'غيّر كلمة سرك من صفحة حسابك.' }, 409);
    resetAdminPassword(deps.sqlite, target.id);
    return c.json(adminsFor(admin.id));
  });

  app.delete('/api/admin/admins/:id', (c) => {
    const admin = requireAdmin(c);
    if (admin instanceof Response) return admin;
    const target = adminsFor(admin.id).items.find((item) => item.id === c.req.param('id'));
    if (!target) return c.json({ error: 'لم نجد هذا المدير.' }, 404);
    if (target.isYou) return c.json({ error: 'لا يمكنك إزالة نفسك. اطلب ذلك من مدير آخر.' }, 409);
    if (target.isPrimary) return c.json({ error: 'رقم المدير الأساسي يتغيّر من إعدادات الخادم فقط.' }, 409);
    removeAdmin(deps.sqlite, target.id);
    return c.json(adminsFor(admin.id));
  });
}
