import type { Hono } from 'hono';
import { deleteCookie, getCookie } from 'hono/cookie';
import { choosePasswordSchema, passwordSignInSchema } from '../../../shared/contracts/password';
import {
  allowPasswordAttempt,
  findPasswordAdmin,
  passwordMatches,
  passwordProblem,
  setAdminPassword,
} from '../../services/admin-password';
import { createSession, getUserBySessionToken } from '../../services/auth-service';
import { PENDING_GOOGLE_COOKIE, consumeAndApplyPendingGoogleLink, deletePendingGoogleLink } from '../../services/google-link';
import {
  SESSION_COOKIE_NAME,
  authConfigMeta,
  isInviteOnly,
  requireStaff,
  resolveClientKey,
  resolveCookieSecure,
  setSessionCookie,
  toAuthUserDto,
  type AppDependencies,
} from '../context';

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
    const inviteOnly = isInviteOnly(deps);
    const findAdmin = () => findPasswordAdmin(deps.sqlite, phone, inviteOnly);
    const admin = findAdmin();
    const isCorrect = admin !== undefined && await passwordMatches(password, admin.passwordHash);
    // Another admin may have removed or reset this one while the check was running, so look again.
    if (!isCorrect || findAdmin()?.passwordHash !== admin.passwordHash) return c.json({ error: 'كلمة السر غير صحيحة.' }, 403);
    const { rawToken } = createSession(deps.db, admin.id, now);
    setSessionCookie(c, deps, rawToken);
    const user = getUserBySessionToken(deps.db, rawToken, now)!;
    const pendingToken = getCookie(c, PENDING_GOOGLE_COOKIE);
    const confirmId = parsed.data.linkPendingGoogleConfirmation;
    const canLink = Boolean(pendingToken && deps.config?.googleClientId && confirmId);
    const googleLinkOutcome = canLink
      ? consumeAndApplyPendingGoogleLink(deps.sqlite, pendingToken, user, inviteOnly, now, {
          expectedConfirmationId: confirmId,
        })
      : 'none';
    if (pendingToken) {
      if (!canLink) deletePendingGoogleLink(deps.sqlite, pendingToken);
      deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure: resolveCookieSecure(c, deps) });
    }
    return c.json({
      user: toAuthUserDto(user, deps),
      ...authConfigMeta(deps, c),
      ...(googleLinkOutcome !== 'none' ? { googleLinkOutcome } : {}),
    });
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
