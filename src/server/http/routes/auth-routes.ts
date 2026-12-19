import { deleteAccount } from '../../services/account-deletion';
import { z } from 'zod';
import type { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  merchantApplicationSchema,
  requestOtpSchema,
  verifyOtpSchema,
} from '../../../shared/contracts/api';
import {
  deleteSessionByToken,
  requestPhoneOtp,
  verifyPhoneOtp,
} from '../../services/auth-service';
import { submitMerchantApplication } from '../../services/listing-service';
import {
  SESSION_COOKIE_NAME,
  getAuthenticatedUser,
  requireVerifiedPhone,
  resolveCookieSecure,
  toAuthUserDto,
  type AppDependencies,
} from '../context';

export function registerAuthRoutes(app: Hono, deps: AppDependencies): void {
  app.post('/api/auth/request-otp', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = requestOtpSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.' }, 400);
    }

    const result = await requestPhoneOtp(
      { db: deps.db, sqlite: deps.sqlite, otpProvider: deps.otpProvider, now: deps.now },
      parsed.data.phone,
    );
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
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
    const parsed = verifyOtpSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة.' }, 400);
    }

    const result = await verifyPhoneOtp(
      { db: deps.db, sqlite: deps.sqlite, otpProvider: deps.otpProvider, now: deps.now },
      parsed.data,
    );
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }

    const secure = resolveCookieSecure(c, deps);
    setCookie(c, SESSION_COOKIE_NAME, result.rawToken, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: 30 * 24 * 60 * 60,
      secure,
    });

    return c.json({ user: toAuthUserDto(result.user) });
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
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
    return c.json({ ok: true });
  });

  app.post('/api/auth/logout', (c) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    deleteSessionByToken(deps.db, token);
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
    return c.json({ ok: true });
  });

  app.get('/api/auth/me', (c) => {
    const user = getAuthenticatedUser(c, deps);
    return c.json({ user: user ? toAuthUserDto(user) : null });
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
