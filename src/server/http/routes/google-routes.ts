import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { OAuth2Client } from 'google-auth-library';
import type { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { palestinePhoneVariants, parsePalestinePhone } from '../../../shared/arabic/normalize';
import { googleCompleteSchema } from '../../../shared/contracts/profile';
import { users } from '../../db/schema';
import { ensureInvited } from '../../services/admins';
import { createSession } from '../../services/auth-service';
import {
  PENDING_GOOGLE_COOKIE,
  createPendingGoogleLink,
  deletePendingGoogleLink,
  readPendingGoogleRecord,
  type PendingGoogleMode,
} from '../../services/google-link';
import {
  invitationExpired,
  invitationRequired,
  invitationTokenAccess,
} from '../../services/invitations';
import { verifyGoogleAuth } from '../../services/google-verify';
import { sha256Hex } from '../../services/phone-requests';
import { profileTextError } from '../../services/profile-service';
import { recordRateLimitHit } from '../../services/rate-limit';
import {
  authConfigMeta,
  getAuthenticatedUser,
  isInviteOnly,
  resolveClientKey,
  resolveCookieSecure,
  setSessionCookie,
  toAuthUserDto,
  type AppDependencies,
  type DbUser,
} from '../context';

const credentialSchema = z.union([
  z.object({ credential: z.string().min(1).max(8192), accessToken: z.undefined().optional() }),
  z.object({ accessToken: z.string().min(1).max(8192), credential: z.undefined().optional() }),
]);

function eligibleForGoogleSignIn(deps: AppDependencies, user: DbUser | null | undefined): user is DbUser {
  if (!user || !user.isAdultConfirmed || (user.role !== 'user' && !user.phoneVerified)) return false;
  return !isInviteOnly(deps) || Boolean(deps.sqlite.prepare(
    'SELECT 1 FROM pilot_invitations WHERE user_id=? AND revoked_at IS NULL',
  ).get(user.id));
}

function eligibleForGoogleLink(deps: AppDependencies, user: DbUser | null | undefined): user is DbUser {
  return Boolean(user?.phoneVerified && eligibleForGoogleSignIn(deps, user));
}

function sanitizeSuggestedName(rawName: string | undefined): string | null {
  const clean = rawName?.trim() ?? '';
  if (clean.length < 2 || clean.length > 40) return null;
  return profileTextError({ aliasName: clean }) === null ? clean : null;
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
    if (!eligibleForGoogleSignIn(deps, member)) return c.json({ error: 'يلزم حساب عضو موثّق.' }, 403);
    if (!member.phoneVerified) {
      return c.json({ error: 'أكّد رقم هاتفك عبر واتساب أولاً قبل فك ربط Google.' }, 409);
    }
    if (member.role === 'admin' && deps.config?.staffWhatsapp && !member.adminPasswordHash) {
      return c.json({ error: 'عيّن كلمة سر أولاً قبل فك ربط Google حتى لا تفقد الدخول لحساب الإدارة.' }, 409);
    }
    sqlite.prepare('DELETE FROM google_accounts WHERE user_id=?').run(member.id);
    return c.json({ linked: false });
  });

  app.post('/api/auth/google/complete', async (c) => {
    const now = deps.now?.() ?? new Date();
    if (!recordRateLimitHit(sqlite, `google-complete:${resolveClientKey(c, deps)}`, now.getTime(), 10 * 60 * 1000, 20)) {
      return c.json({ error: 'محاولات كثيرة. انتظر بضع دقائق ثم حاول من جديد.' }, 429);
    }
    const parsedBody = googleCompleteSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsedBody.success) {
      return c.json({ error: parsedBody.error.issues[0]?.message ?? 'بيانات غير صالحة.' }, 400);
    }
    const rawPhone = parsedBody.data.phone?.trim();
    const parsedPhone = rawPhone ? parsePalestinePhone(rawPhone) : null;
    if (rawPhone && !parsedPhone) return c.json({ error: 'رقم الهاتف غير صالح.' }, 400);
    const textError = profileTextError({ aliasName: parsedBody.data.aliasName, area: parsedBody.data.area });
    if (textError) return c.json({ error: textError }, 400);

    const pendingToken = getCookie(c, PENDING_GOOGLE_COOKIE);
    if (!pendingToken) {
      return c.json({ error: 'انتهت جلسة التسجيل بحساب Google. حاول من جديد.' }, 401);
    }

    const nowIso = now.toISOString();
    const phoneVariants = parsedPhone ? palestinePhoneVariants(parsedPhone.e164) : [];
    const phonePlaceholders = phoneVariants.map(() => '?').join(', ');
    const inviteHeader = c.req.header('X-Invitation') ?? '';
    const inviteOnly = isInviteOnly(deps);

    type CompleteOutcome =
      | { ok: true; user: DbUser; rawToken: string }
      | { ok: false; status: 401 | 403 | 409 | 410 | 429; clearCookie: boolean; code?: string; error: string };

    let outcome: CompleteOutcome;
    try {
      outcome = sqlite.transaction((): CompleteOutcome => {
        const pending = readPendingGoogleRecord(sqlite, pendingToken, now);
        if (!pending || pending.mode !== 'signup') {
          return {
            ok: false,
            status: 401,
            clearCookie: !pending,
            error: 'انتهت جلسة التسجيل بحساب Google. حاول من جديد.',
          };
        }
        if (!recordRateLimitHit(sqlite, `google-complete-sub:${sha256Hex(pending.subject)}`, now.getTime(), 10 * 60 * 1000, 5)) {
          return {
            ok: false,
            status: 429,
            clearCookie: false,
            error: 'محاولات كثيرة. انتظر بضع دقائق ثم حاول من جديد.',
          };
        }
        if (linkedUser.get(pending.subject)) {
          deletePendingGoogleLink(sqlite, pendingToken);
          return {
            ok: false,
            status: 409,
            clearCookie: true,
            code: 'GOOGLE_ALREADY_LINKED',
            error: 'حساب Google مرتبط بحساب آخر بالفعل.',
          };
        }
        let inviteId: string | null = null;
        if (inviteOnly) {
          const invite = invitationTokenAccess(sqlite, inviteHeader, now);
          if (!invite.ok) {
            return invite.reason === 'expired'
              ? { ok: false, status: 410, clearCookie: false, error: invitationExpired.error }
              : { ok: false, status: 403, clearCookie: false, error: invitationRequired.error };
          }
          inviteId = invite.id;
        }
        if (parsedPhone && phoneVariants.length > 0) {
          const existingPhone = sqlite
            .prepare(`SELECT 1 FROM users WHERE phone_e164 IN (${phonePlaceholders}) LIMIT 1`)
            .get(...phoneVariants);
          if (existingPhone) {
            return {
              ok: false,
              status: 409,
              clearCookie: false,
              code: 'PHONE_ALREADY_REGISTERED',
              error: 'هذا الرقم مسجّل مسبقاً. إذا كان حسابك، يمكنك الدخول برقم الهاتف لإكمال الدخول بأمان.',
            };
          }
        }

        const userId = `usr_${crypto.randomUUID()}`;
        deps.db.insert(users).values({
          id: userId,
          phoneE164: parsedPhone ? parsedPhone.e164 : `unverified-${userId}`,
          phoneVerified: false,
          isAdultConfirmed: true,
          role: 'user',
          aliasName: parsedBody.data.aliasName,
          area: parsedBody.data.area,
          isApprovedMerchant: false,
          merchantApplicationStatus: 'none',
          isFlagged: false,
          completedSalesCount: 0,
          createdAt: nowIso,
        }).run();

        sqlite.prepare('INSERT INTO google_accounts(subject, user_id) VALUES (?, ?)').run(pending.subject, userId);

        if (inviteId) {
          const claimed = sqlite.prepare(
            'UPDATE pilot_invitations SET user_id = ?, token_hash = NULL, used_at = ?, expires_at = NULL WHERE id = ? AND revoked_at IS NULL AND user_id IS NULL',
          ).run(userId, nowIso, inviteId);
          if (claimed.changes !== 1) throw new Error('INVITE_CLAIM_FAILED');
        } else if (!inviteOnly) {
          ensureInvited(sqlite, userId, 'تسجيل مفتوح عبر Google', nowIso);
        }

        deletePendingGoogleLink(sqlite, pendingToken);
        const user = deps.db.select().from(users).where(eq(users.id, userId)).get()!;
        const { rawToken } = createSession(deps.db, userId, now);
        return { ok: true, user, rawToken };
      }).immediate();
    } catch (err) {
      if (err instanceof Error && err.message === 'INVITE_CLAIM_FAILED') {
        return c.json({ error: invitationRequired.error }, 403);
      }
      throw err;
    }

    const secure = resolveCookieSecure(c, deps);
    if (!outcome.ok) {
      if (outcome.clearCookie) deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure });
      return c.json({ error: outcome.error, ...(outcome.code ? { code: outcome.code } : {}) }, outcome.status);
    }

    deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure });
    setSessionCookie(c, deps, outcome.rawToken);
    return c.json({ user: toAuthUserDto(outcome.user, deps), ...authConfigMeta(deps, c) });
  });

  app.on('POST', ['/api/auth/google', '/api/auth/google/link'], async (c) => {
    const linking = c.req.path.endsWith('/link');
    const member = linking ? getAuthenticatedUser(c, deps) : null;
    if (linking && !member) return c.json({ error: 'سجّل الدخول أولاً.' }, 401);
    if (member && !eligibleForGoogleLink(deps, member)) return c.json({ error: 'يلزم حساب عضو برقم موثّق.' }, 403);
    const body = credentialSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'بيانات غير صالحة.' }, 400);
    const now = deps.now?.() ?? new Date();
    if (!recordRateLimitHit(sqlite, `google-verify:${resolveClientKey(c, deps)}`, now.getTime(), 10 * 60 * 1000, 30)) {
      return c.json({ error: 'محاولات كثيرة. انتظر بضع دقائق ثم حاول من جديد.' }, 429);
    }
    const payload = await verifyGoogleAuth(client, body.data, audience, now.getTime());
    const subject = payload?.sub;
    if (!subject) return c.json({ error: 'تعذّر تأكيد حساب Google.' }, 401);

    const secure = resolveCookieSecure(c, deps);
    if (member) {
      const current = getAuthenticatedUser(c, deps);
      if (!eligibleForGoogleLink(deps, current) || current.id !== member.id) return c.json({ error: 'تعذّر ربط الحساب.' }, 403);
      sqlite.prepare('INSERT INTO google_accounts(subject,user_id) VALUES (?,?) ON CONFLICT DO NOTHING').run(subject, member.id);
      if (linkedUser.get(subject) !== member.id) return c.json({ error: 'أحد الحسابين مرتبط بحساب آخر.' }, 409);
      deletePendingGoogleLink(sqlite, getCookie(c, PENDING_GOOGLE_COOKIE));
      deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure });
      return c.json({ linked: true });
    }

    const id = linkedUser.get(subject);
    if (!id) {
      if (!recordRateLimitHit(sqlite, `google:${resolveClientKey(c, deps)}`, now.getTime(), 10 * 60 * 1000, 20)) {
        return c.json({ error: 'محاولات كثيرة. انتظر بضع دقائق ثم حاول من جديد.' }, 429);
      }
      let mode: PendingGoogleMode = 'signup';
      if (isInviteOnly(deps)) {
        const invite = invitationTokenAccess(sqlite, c.req.header('X-Invitation') ?? '', now);
        if (!invite.ok && invite.reason === 'expired') {
          return c.json({ error: invitationExpired.error }, invitationExpired.status);
        }
        mode = invite.ok ? 'signup' : 'link';
      }
      deletePendingGoogleLink(sqlite, getCookie(c, PENDING_GOOGLE_COOKIE));
      const label = (payload?.email_verified && payload.email ? payload.email : payload?.name) ?? null;
      const suggestedName = sanitizeSuggestedName(payload?.name);
      const { rawToken, expiresAt, confirmationId } = createPendingGoogleLink(sqlite, { subject, label, suggestedName, mode }, now);
      setCookie(c, PENDING_GOOGLE_COOKIE, rawToken, {
        path: '/api/auth',
        httpOnly: true,
        sameSite: 'Strict',
        secure,
      });
      return c.json({ pendingLink: true, pendingMode: mode, googleLabel: label, suggestedName, expiresAt, confirmationId });
    }
    const user = deps.db.select().from(users).where(eq(users.id, id)).get();
    if (!eligibleForGoogleSignIn(deps, user)) return c.json({ error: 'لا يمكن الدخول بهذا الحساب.' }, 403);
    deletePendingGoogleLink(sqlite, getCookie(c, PENDING_GOOGLE_COOKIE));
    deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure });
    const { rawToken } = createSession(deps.db, id, now);
    setSessionCookie(c, deps, rawToken);
    return c.json({ user: toAuthUserDto(user, deps), ...authConfigMeta(deps, c) });
  });
}
