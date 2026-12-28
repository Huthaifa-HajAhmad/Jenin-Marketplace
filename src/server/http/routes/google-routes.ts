import { eq } from 'drizzle-orm';
import { OAuth2Client } from 'google-auth-library';
import type { Hono } from 'hono';
import { z } from 'zod';
import { users } from '../../db/schema';
import { createSession } from '../../services/auth-service';
import { authConfigMeta, getAuthenticatedUser, setSessionCookie, toAuthUserDto, type AppDependencies, type DbUser } from '../context';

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

  app.on('POST', ['/api/auth/google', '/api/auth/google/link'], async (c) => {
    const linking = c.req.path.endsWith('/link');
    const member = linking ? getAuthenticatedUser(c, deps) : null;
    if (linking && !member) return c.json({ error: 'سجّل الدخول أولاً.' }, 401);
    if (member && !eligible(deps, member)) return c.json({ error: 'يلزم حساب عضو برقم موثّق.' }, 403);
    const body = credentialSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'بيانات غير صالحة.' }, 400);
    const ticket = await client.verifyIdToken({ idToken: body.data.credential, audience }).catch(() => null);
    const subject = ticket?.getPayload()?.sub;
    if (!subject) return c.json({ error: 'تعذّر تأكيد حساب Google.' }, 401);

    if (member) {
      const current = getAuthenticatedUser(c, deps);
      if (!eligible(deps, current) || current.id !== member.id) return c.json({ error: 'تعذّر ربط الحساب.' }, 403);
      sqlite.prepare('INSERT INTO google_accounts(subject,user_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(subject, member.id);
      if (linkedUser.get(subject) !== member.id) return c.json({ error: 'أحد الحسابين مرتبط بحساب آخر.' }, 409);
      return c.json({ linked: true });
    }

    const id = linkedUser.get(subject);
    if (!id) return c.json({ error: 'ادخل برقم الهاتف أولاً، ثم اربط Google من صفحة حسابي.' }, 404);
    const user = deps.db.select().from(users).where(eq(users.id, id)).get();
    if (!eligible(deps, user)) return c.json({ error: 'لا يمكن الدخول بهذا الحساب.' }, 403);
    const { rawToken } = createSession(deps.db, id, deps.now?.() ?? new Date());
    setSessionCookie(c, deps, rawToken);
    return c.json({ user: toAuthUserDto(user, deps), ...authConfigMeta(deps) });
  });
}
