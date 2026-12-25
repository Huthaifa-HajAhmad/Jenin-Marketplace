import type { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { choosePasswordSchema, passwordSignInSchema } from '../../../shared/contracts/password';
import {
  allowPasswordAttempt,
  findPasswordAdmin,
  passwordMatches,
  passwordProblem,
  setAdminPassword,
} from '../../services/admin-password';
import { createSession } from '../../services/auth-service';
import { SESSION_COOKIE_NAME, requireStaff, resolveClientKey, setSessionCookie, type AppDependencies } from '../context';

const TOO_MANY_TRIES = 'محاولات كثيرة. انتظر 10 دقائق ثم حاول من جديد.';

/** Admins sign in with their phone number and their own password. */
export function registerPasswordRoutes(app: Hono, deps: AppDependencies): void {
  const currentTime = () => (deps.now ?? (() => new Date()))();

  app.post('/api/auth/password-sign-in', async (c) => {
    const parsed = passwordSignInSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]!.message }, 400);
    const { phone, password } = parsed.data;
    const now = currentTime();
    if (!allowPasswordAttempt(deps.sqlite, resolveClientKey(c, deps), phone, now.getTime())) return c.json({ error: TOO_MANY_TRIES }, 429);
    const admin = findPasswordAdmin(deps.sqlite, phone, Boolean(deps.config?.inviteOnly));
    if (!admin || !(await passwordMatches(password, admin.passwordHash))) return c.json({ error: 'كلمة السر غير صحيحة.' }, 403);
    setSessionCookie(c, deps, createSession(deps.db, admin.id, now).rawToken);
    return c.json({ ok: true });
  });

  app.post('/api/auth/password', async (c) => {
    const admin = requireStaff(c, deps);
    if (admin instanceof Response) return admin;
    if (admin.role !== 'admin') return c.json({ error: 'كلمة السر للمديرين فقط.' }, 403);
    const parsed = choosePasswordSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]!.message }, 400);
    const { password, currentPassword = '' } = parsed.data;
    const problem = passwordProblem(password, admin.phoneE164);
    if (problem) return c.json({ error: problem }, 400);
    if (admin.adminPasswordHash) {
      if (!allowPasswordAttempt(deps.sqlite, resolveClientKey(c, deps), admin.phoneE164, currentTime().getTime())) return c.json({ error: TOO_MANY_TRIES }, 429);
      if (!(await passwordMatches(currentPassword, admin.adminPasswordHash))) return c.json({ error: 'كلمة السر الحالية غير صحيحة.' }, 403);
    }
    await setAdminPassword(deps.sqlite, admin.id, password, getCookie(c, SESSION_COOKIE_NAME));
    return c.json({ ok: true });
  });
}
