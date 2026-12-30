import { deleteAccount } from '../../services/account-deletion';
import { z } from 'zod';
import type { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  merchantApplicationSchema,
  requestOtpSchema,
  verifyOtpSchema,
} from '../../../shared/contracts/api';
import { profileSchema, updateProfileSchema } from '../../../shared/contracts/profile';
import { profileTextError, saveProfile, updateProfile } from '../../services/profile-service';
import {
  endSession,
  requestPhoneOtp,
  verifyPhoneOtp,
} from '../../services/auth-service';
import { STAFF_REQUEST_TTL_MS } from '../../services/phone-requests';
import {
  PENDING_GOOGLE_COOKIE,
  consumeAndApplyPendingGoogleLink,
  deletePendingGoogleLink,
} from '../../services/google-link';
import { ensureInvited } from '../../services/admins';
import { isInvitedAdminPhone } from '../../services/staff-confirmation';
import { submitMerchantApplication } from '../../services/listing-service';
import {
  SESSION_COOKIE_NAME,
  authConfigMeta,
  getAuthenticatedUser,
  googleClientIdForRequest,
  guestAuthMeta,
  isInviteOnly,
  pendingGoogleMeta,
  readRuntimeInviteOnly,
  requireVerifiedPhone,
  resolveClientKey,
  resolveCookieSecure,
  setSessionCookie,
  toAuthUserDto,
  type AppDependencies,
} from '../context';

/** The device's push address. An unreadable body must not stop anyone signing out. */
const logoutSchema = z.object({ pushEndpoint: z.string().max(2000).optional() });

export function registerAuthRoutes(app: Hono, deps: AppDependencies): void {
  app.post('/api/auth/request-otp', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = requestOtpSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.' }, 400);
    }

    const clientKey = resolveClientKey(c, deps);
    const result = await requestPhoneOtp(
      {
        ...deps, staffWhatsapp: deps.config?.staffWhatsapp,
        clientKey,
        authenticatedUserId: getAuthenticatedUser(c, deps)?.id,
        invitation: isInviteOnly(deps) ? c.req.header('X-Invitation') ?? '' : undefined,
      },
      parsed.data.phone,
    );
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }

    if (result.passwordRequired) return c.json({ phoneE164: result.phoneE164, passwordRequired: true });
    if (result.browserProof) {
      const adminApprovalRequired = isInvitedAdminPhone(deps.sqlite, result.phoneE164, isInviteOnly(deps));
      setCookie(c, 'jenin_proof', result.browserProof, {
        path: '/api/auth', maxAge: STAFF_REQUEST_TTL_MS / 1000, httpOnly: true, sameSite: 'Strict', secure: resolveCookieSecure(c, deps),
      });
      return c.json({
        reference: result.reference,
        staffWhatsapp: result.staffWhatsapp,
        phoneE164: result.phoneE164,
        expiresAt: result.expiresAt,
        ...(adminApprovalRequired ? { adminApprovalRequired: true } : {}),
        ...(deps.config?.whatsappAppSecret && !adminApprovalRequired ? { whatsappAutoVerify: true } : {}),
      });
    }
    return c.json({
      phoneE164: result.phoneE164,
      maskedDestination: result.maskedDestination,
      provider: result.provider,
      expiresAt: result.expiresAt,
      ...(result.devCode ? { devCode: result.devCode } : {}),
    });
  });

  app.post('/api/auth/verify-otp', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const proof = getCookie(c, 'jenin_proof');
    if (deps.config?.staffWhatsapp && !proof) return c.json({ error: 'ارجع للمتصفح الذي طلب التحقق.' }, 403);
    const parsed = deps.config?.staffWhatsapp
      ? verifyOtpSchema.omit({ code: true }).transform(data => ({ ...data, code: proof! })).safeParse(raw)
      : verifyOtpSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.' }, 400);
    }

    const inviteOnly = isInviteOnly(deps);
    const result = await verifyPhoneOtp(
      {
        ...deps, staffWhatsapp: deps.config?.staffWhatsapp,
        authenticatedUserId: getAuthenticatedUser(c, deps)?.id,
        invitation: inviteOnly ? c.req.header('X-Invitation') ?? '' : undefined,
      },
      parsed.data,
    );
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }

    const secure = resolveCookieSecure(c, deps);
    if (deps.config?.staffWhatsapp) deleteCookie(c, 'jenin_proof', { path: '/api/auth', secure });
    setSessionCookie(c, deps, result.rawToken);

    const now = (deps.now ?? (() => new Date()))();
    if (readRuntimeInviteOnly(deps.sqlite) === false) {
      ensureInvited(deps.sqlite, result.user.id, 'تسجيل مفتوح', now.toISOString());
    }
    const pendingToken = getCookie(c, PENDING_GOOGLE_COOKIE);
    const confirmId = parsed.data.linkPendingGoogleConfirmation;
    const wantsLink = result.user.role === 'user'
      ? Boolean(confirmId || parsed.data.linkPendingGoogle === true)
      : Boolean(confirmId);
    const canLinkPending = Boolean(pendingToken && deps.config?.googleClientId && wantsLink);
    const googleLinkOutcome = canLinkPending
      ? consumeAndApplyPendingGoogleLink(
          deps.sqlite,
          pendingToken,
          result.user,
          inviteOnly,
          now,
          confirmId ? { expectedConfirmationId: confirmId } : undefined,
        )
      : 'none';
    if (pendingToken) {
      if (!canLinkPending) deletePendingGoogleLink(deps.sqlite, pendingToken);
      if (!canLinkPending || googleLinkOutcome !== 'defer') {
        deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure });
      }
    }

    return c.json({
      user: toAuthUserDto(result.user, deps),
      ...authConfigMeta(deps, c),
      ...(googleLinkOutcome !== 'none' && googleLinkOutcome !== 'defer' ? { googleLinkOutcome } : {}),
    });
  });

  app.delete('/api/auth/account', async (c) => {
    const confirmation = z.object({ confirm: z.literal(true) }).safeParse(await c.req.json().catch(() => null));
    const user = getAuthenticatedUser(c, deps);
    if (!user) return c.json({ error: 'سجّل الدخول أولاً.' }, 401);
    if (user.role !== 'user') return c.json({ error: 'لا يمكن حذف حساب الإدارة.' }, 403);
    if (!confirmation.success) return c.json({ error: 'أكّد حذف الحساب.' }, 400);
    if (!deleteAccount(deps.sqlite, user.id, (deps.now ?? (() => new Date()))().toISOString())) {
      return c.json({ error: 'تعذّر الحذف. أكمل المعاملات المعلّقة أو راجع الإدارة.' }, 409);
    }
    const secure = resolveCookieSecure(c, deps);
    deletePendingGoogleLink(deps.sqlite, getCookie(c, PENDING_GOOGLE_COOKIE));
    deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure });
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/', secure });
    return c.json({ ok: true });
  });

  app.post('/api/auth/profile', async (c) => {
    const user = getAuthenticatedUser(c, deps);
    if (!user?.phoneVerified) return c.json({ error: 'سجّل الدخول أولاً.' }, 401);
    // Onboarding step only; completed accounts edit via PATCH /api/auth/profile.
    if (user.isAdultConfirmed) return c.json({ error: 'ملفك الشخصي مكتمل.' }, 409);
    const parsed = profileSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.' }, 400);
    const textError = profileTextError(parsed.data);
    if (textError) return c.json({ error: textError }, 400);
    const saved = saveProfile(deps.db, user.id, parsed.data);
    const pendingToken = getCookie(c, PENDING_GOOGLE_COOKIE);
    const confirmId = parsed.data.linkPendingGoogleConfirmation;
    const wantsLink = saved.role === 'user'
      ? Boolean(confirmId || parsed.data.linkPendingGoogle === true)
      : Boolean(confirmId);
    const canLinkPending = Boolean(pendingToken && deps.config?.googleClientId && wantsLink);
    const googleLinkOutcome = canLinkPending
      ? consumeAndApplyPendingGoogleLink(
          deps.sqlite,
          pendingToken,
          saved,
          isInviteOnly(deps),
          (deps.now ?? (() => new Date()))(),
          confirmId ? { expectedConfirmationId: confirmId } : undefined,
        )
      : 'none';
    if (pendingToken) {
      if (!canLinkPending) deletePendingGoogleLink(deps.sqlite, pendingToken);
      deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure: resolveCookieSecure(c, deps) });
    }
    return c.json({
      user: toAuthUserDto(saved, deps),
      ...(googleLinkOutcome !== 'none' && googleLinkOutcome !== 'defer' ? { googleLinkOutcome } : {}),
    });
  });

  app.patch('/api/auth/profile', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const parsed = updateProfileSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.' }, 400);
    const textError = profileTextError(parsed.data);
    if (textError) return c.json({ error: textError }, 400);
    return c.json({ user: toAuthUserDto(updateProfile(deps.db, userOrRes.id, parsed.data), deps) });
  });

  app.post('/api/auth/logout', async (c) => {
    const body = logoutSchema.safeParse(await c.req.json().catch(() => null));
    endSession(deps, getCookie(c, SESSION_COOKIE_NAME), body.data?.pushEndpoint);
    const secure = resolveCookieSecure(c, deps);
    deletePendingGoogleLink(deps.sqlite, getCookie(c, PENDING_GOOGLE_COOKIE));
    deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure });
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/', secure });
    return c.json({ ok: true });
  });

  app.get('/api/auth/me', (c) => {
    const user = getAuthenticatedUser(c, deps);
    c.header('Cache-Control', 'private, no-store');
    if (!user) return c.json(guestAuthMeta(c, deps));
    const pendingGoogle = !user.isAdultConfirmed
      ? pendingGoogleMeta(c, deps, googleClientIdForRequest(c, deps))
      : undefined;
    return c.json({
      user: toAuthUserDto(user, deps),
      ...authConfigMeta(deps, c),
      ...(pendingGoogle ? { pendingGoogle } : {}),
    });
  });

  app.post('/api/auth/merchant-application', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;

    const raw = await c.req.json().catch(() => null);
    const parsed = merchantApplicationSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.' }, 400);
    }

    const res = submitMerchantApplication(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      userOrRes.id,
      parsed.data,
    );
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ status: res.status });
  });
}
