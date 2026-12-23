import crypto from 'node:crypto';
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
import { STAFF_REQUEST_TTL_MS, allowBootstrapAttempt, sha256Hex } from '../../services/phone-requests';
import { confirmSender } from '../../services/staff-confirmation';
import { submitMerchantApplication } from '../../services/listing-service';
import {
  SESSION_COOKIE_NAME,
  getAuthenticatedUser,
  requireVerifiedPhone,
  resolveClientKey,
  resolveCookieSecure,
  toAuthUserDto,
  type AppDependencies,
} from '../context';

/** The device's push address. An unreadable body must not stop anyone signing out. */
const logoutSchema = z.object({ pushEndpoint: z.string().max(2000).optional() });

function authConfigMeta(deps: AppDependencies) {
  return {
    ...(deps.config?.staffReceipts ? { staffReceipts: true } : {}),
    ...(deps.config?.pilotPayments ? { pilotPayments: deps.config.pilotPayments } : {}),
    ...(deps.config?.inviteOnly ? { inviteOnly: true } : {}),
    ...(deps.config?.staffWhatsapp ? { staffWhatsapp: deps.config.staffWhatsapp } : {}),
    ...(deps.config?.whatsappAppSecret ? { whatsappAutoVerify: true } : {}),
  };
}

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
        invitation: deps.config?.inviteOnly ? c.req.header('X-Invitation') ?? '' : undefined,
      },
      parsed.data.phone,
    );
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }

    if (result.browserProof) {
      setCookie(c, 'jenin_proof', result.browserProof, {
        path: '/api/auth', maxAge: STAFF_REQUEST_TTL_MS / 1000, httpOnly: true, sameSite: 'Strict', secure: resolveCookieSecure(c, deps),
      });
      const bootstrapAvailable = Boolean(deps.config?.adminBootstrapToken);
      return c.json({
        reference: result.reference,
        staffWhatsapp: result.staffWhatsapp,
        phoneE164: result.phoneE164,
        expiresAt: result.expiresAt,
        ...(bootstrapAvailable ? { bootstrapAvailable: true } : {}),
        ...(deps.config?.whatsappAppSecret ? { whatsappAutoVerify: true } : {}),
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

  app.post('/api/auth/bootstrap-confirm', async (c) => {
    if (!deps.config?.staffWhatsapp || !deps.config?.adminPhone || !deps.config?.adminBootstrapToken) {
      return c.json({ error: 'غير متاح.' }, 404);
    }
    const raw = await c.req.json().catch(() => null);
    const parsed = z.object({
      reference: z.string().trim().min(5).max(80),
      token: z.string().trim().min(1).max(200),
    }).safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'بيانات غير صالحة.' }, 400);
    }
    const now = (deps.now ?? (() => new Date()))();
    if (!allowBootstrapAttempt(deps.sqlite, resolveClientKey(c, deps), now.getTime())) {
      return c.json({ error: 'محاولات كثيرة. انتظر بضع دقائق.' }, 429);
    }
    const suppliedHash = Buffer.from(sha256Hex(parsed.data.token), 'utf8');
    const expectedHash = Buffer.from(sha256Hex(deps.config.adminBootstrapToken), 'utf8');
    const tokenMatches = suppliedHash.length === expectedHash.length && crypto.timingSafeEqual(suppliedHash, expectedHash);
    if (!tokenMatches) {
      return c.json({ error: 'تعذّر تأكيد رمز التهيئة.' }, 403);
    }
    const confirmed = confirmSender(
      deps.sqlite,
      parsed.data.reference,
      deps.config.adminPhone,
      now,
      { actor: 'admin-bootstrap', note: 'تفعيل دخول المشرف' },
    );
    if (!confirmed) {
      return c.json({ error: 'تعذّر تأكيد رمز التهيئة.' }, 403);
    }
    return c.json({ ok: true });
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

    const result = await verifyPhoneOtp(
      {
        ...deps, staffWhatsapp: deps.config?.staffWhatsapp,
        invitation: deps.config?.inviteOnly ? c.req.header('X-Invitation') ?? '' : undefined,
      },
      parsed.data,
    );
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }

    const secure = resolveCookieSecure(c, deps);
    if (deps.config?.staffWhatsapp) deleteCookie(c, 'jenin_proof', { path: '/api/auth', secure });
    setCookie(c, SESSION_COOKIE_NAME, result.rawToken, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: 30 * 24 * 60 * 60,
      secure,
    });

    return c.json({ user: toAuthUserDto(result.user), ...authConfigMeta(deps) });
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
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/', secure: resolveCookieSecure(c, deps) });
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
    return c.json({ user: toAuthUserDto(saveProfile(deps.db, user.id, parsed.data)) });
  });

  app.patch('/api/auth/profile', async (c) => {
    const userOrRes = requireVerifiedPhone(c, deps);
    if (userOrRes instanceof Response) return userOrRes;
    const parsed = updateProfileSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.' }, 400);
    const textError = profileTextError(parsed.data);
    if (textError) return c.json({ error: textError }, 400);
    return c.json({ user: toAuthUserDto(updateProfile(deps.db, userOrRes.id, parsed.data)) });
  });

  app.post('/api/auth/logout', async (c) => {
    const body = logoutSchema.safeParse(await c.req.json().catch(() => null));
    endSession(deps, getCookie(c, SESSION_COOKIE_NAME), body.data?.pushEndpoint);
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/', secure: resolveCookieSecure(c, deps) });
    return c.json({ ok: true });
  });

  app.get('/api/auth/me', (c) => {
    const user = getAuthenticatedUser(c, deps);
    if (!user) return c.json({ user: null });
    return c.json({ user: toAuthUserDto(user), ...authConfigMeta(deps) });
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
