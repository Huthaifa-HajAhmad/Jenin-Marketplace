import { eq } from 'drizzle-orm';
import { OAuth2Client } from 'google-auth-library';
import type { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { users } from '../../db/schema';
import { createSession } from '../../services/auth-service';
import {
  PENDING_GOOGLE_COOKIE,
  createPendingGoogleLink,
  deletePendingGoogleLink,
} from '../../services/google-link';
import { recordRateLimitHit } from '../../services/rate-limit';
import {
  authConfigMeta,
  getAuthenticatedUser,
  resolveClientKey,
  resolveCookieSecure,
  setSessionCookie,
  toAuthUserDto,
  type AppDependencies,
  type DbUser,
} from '../context';

const credentialSchema = z.object({ credential: z.string().min(1).max(8192) });

function eligible(deps: AppDependencies, user: DbUser | null | undefined): user is DbUser {
  if (!user?.phoneVerified || !user.isAdultConfirmed || user.role !== 'user') return false;
  return !deps.config?.inviteOnly || Boolean(deps.sqlite.prepare(
    'SELECT 1 FROM pilot_invitations WHERE user_id=? AND revoked_at IS NULL',
  ).get(user.id));
}

export function registerGoogleRoutes(app: Hono, deps: AppDependencies) {
  const audience = deps.config?.googleClientId;
  if (!audience) return;
  const client = new OAuth2Client();
  const { sqlite } = deps;
  const linkedUser = sqlite.prepare<[string], string>('SELECT user_id FROM google_accounts WHERE subject=?').pluck();

  app.delete('/api/auth/google/pending', (c) => {
    const token = getCookie(c, PENDING_GOOGLE_COOKIE);
    deletePendingGoogleLink(sqlite, token);
    deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure: resolveCookieSecure(c, deps) });
    return c.json({ ok: true });
  });

  app.delete('/api/auth/google/link', (c) => {
    const member = getAuthenticatedUser(c, deps);
    if (!member) return c.json({ error: 'سجّل الدخول أولاً.' }, 401);
    if (!eligible(deps, member)) return c.json({ error: 'يلزم حساب عضو برقم موثّق.' }, 403);
    sqlite.prepare('DELETE FROM google_accounts WHERE user_id=?').run(member.id);
    return c.json({ linked: false });
  });

  app.on('POST', ['/api/auth/google', '/api/auth/google/link'], async (c) => {
    const linking = c.req.path.endsWith('/link');
    const member = linking ? getAuthenticatedUser(c, deps) : null;
    if (linking && !member) return c.json({ error: 'سجّل الدخول أولاً.' }, 401);
    if (member && !eligible(deps, member)) return c.json({ error: 'يلزم حساب عضو برقم موثّق.' }, 403);
    const body = credentialSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'بيانات غير صالحة.' }, 400);
    const ticket = await client.verifyIdToken({ idToken: body.data.credential, audience }).catch(() => null);
    const payload = ticket?.getPayload();
    const subject = payload?.sub;
    if (!subject) return c.json({ error: 'تعذّر تأكيد حساب Google.' }, 401);

    const secure = resolveCookieSecure(c, deps);
    if (member) {
      const current = getAuthenticatedUser(c, deps);
      if (!eligible(deps, current) || current.id !== member.id) return c.json({ error: 'تعذّر ربط الحساب.' }, 403);
      sqlite.prepare('INSERT INTO google_accounts(subject,user_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(subject, member.id);
      if (linkedUser.get(subject) !== member.id) return c.json({ error: 'أحد الحسابين مرتبط بحساب آخر.' }, 409);
      deletePendingGoogleLink(sqlite, getCookie(c, PENDING_GOOGLE_COOKIE));
      deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure });
      return c.json({ linked: true });
    }

    const now = deps.now?.() ?? new Date();
    const id = linkedUser.get(subject);
    if (!id) {
      if (!recordRateLimitHit(sqlite, `google:${resolveClientKey(c, deps)}`, now.getTime(), 10 * 60 * 1000, 20)) {
        return c.json({ error: 'محاولات كثيرة. انتظر بضع دقائق ثم حاول من جديد.' }, 429);
      }
      deletePendingGoogleLink(sqlite, getCookie(c, PENDING_GOOGLE_COOKIE));
      const label = (payload?.email_verified && payload.email ? payload.email : payload?.name) ?? null;
      const { rawToken, expiresAt } = createPendingGoogleLink(sqlite, { subject, label }, now);
      setCookie(c, PENDING_GOOGLE_COOKIE, rawToken, {
        path: '/api/auth',
        httpOnly: true,
        sameSite: 'Strict',
        secure,
      });
      return c.json({ pendingLink: true, googleLabel: label, expiresAt });
    }
    const user = deps.db.select().from(users).where(eq(users.id, id)).get();
    if (!eligible(deps, user)) return c.json({ error: 'لا يمكن الدخول بهذا الحساب.' }, 403);
    deletePendingGoogleLink(sqlite, getCookie(c, PENDING_GOOGLE_COOKIE));
    deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure });
    const { rawToken } = createSession(deps.db, id, now);
    setSessionCookie(c, deps, rawToken);
    return c.json({ user: toAuthUserDto(user, deps), ...authConfigMeta(deps, c) });
  });
}
