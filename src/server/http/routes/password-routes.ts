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
import { createSession, getUserBySessionToken } from '../../services/auth-service';
import { SESSION_COOKIE_NAME, requireStaff, authConfigMeta, resolveClientKey, setSessionCookie, toAuthUserDto, type AppDependencies } from '../context';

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
    const findAdmin = () => findPasswordAdmin(deps.sqlite, phone, Boolean(deps.config?.inviteOnly));
    const admin = findAdmin();
    const isCorrect = admin !== undefined && await passwordMatches(password, admin.passwordHash);
    // Another admin may have removed or reset this one while the check was running, so look again.
    if (!isCorrect || findAdmin()?.passwordHash !== admin.passwordHash) return c.json({ error: 'كلمة السر غير صحيحة.' }, 403);
    const { rawToken } = createSession(deps.db, admin.id, now);
    setSessionCookie(c, deps, rawToken);
    return c.json({ user: toAuthUserDto(getUserBySessionToken(deps.db, rawToken, now)!, deps), ...authConfigMeta(deps) });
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
    const isSaved = await setAdminPassword(deps.sqlite, admin.id, password, {
      replaces: admin.adminPasswordHash, keepSession: getCookie(c, SESSION_COOKIE_NAME),
    });
    if (!isSaved) return c.json({ error: 'تغيّر حسابك الآن. سجّل الدخول من جديد.' }, 409);
    return c.json({ ok: true });
  });
}
