import { isIP } from 'node:net';
import type Database from 'better-sqlite3';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { CashCollectionProvider } from '../adapters/cash-collection';
import type { ImageStorageProvider } from '../adapters/image-storage';
import { maskPhoneE164, type PhoneVerificationProvider } from '../adapters/phone-verification';
import type { PushDeliveryProvider } from '../adapters/web-push';
import type { AppDb } from '../db/connection';
import { users } from '../db/schema';
import { SESSION_TTL_MS, getUserBySessionToken } from '../services/auth-service';
import {
  PENDING_GOOGLE_COOKIE,
  deletePendingGoogleLink,
  readPendingGoogleLink,
  upgradePendingGoogleToSignup,
} from '../services/google-link';
import { DEFAULT_PARCEL_DELIVERY_FEE_AGOROT } from '../../domain/orders/consolidation';
import { invitationTokenAccess } from '../services/invitations';
import { DEFAULT_STOREFRONT_THEME, type StorefrontTheme } from '../../shared/contracts/storefront-theme';
import type { PilotPaymentsMode } from '../settings';

export const SESSION_COOKIE_NAME = 'jenin_session';

export interface AppDependencies {
  db: AppDb;
  sqlite: Database.Database;
  otpProvider: PhoneVerificationProvider;
  imageStorage: ImageStorageProvider;
  cashProvider?: CashCollectionProvider;
  pushProvider?: PushDeliveryProvider;
  webDistDir?: string;
  now?: () => Date;
  config?: {
    googleClientId?: string;
    inviteOnly?: boolean;
    staffWhatsapp?: string;
    staffReceipts?: boolean;
    pilotPayments?: PilotPaymentsMode;
    adminPhone?: string;
    whatsappWebhookVerifyToken?: string;
    whatsappAppSecret?: string;
    whatsappAccessToken?: string;
    whatsappPhoneNumberId?: string;
    vapidPublicKey?: string;
    maintenanceToken?: string;
    enableLazyMaintenance?: boolean;
    inspectionDecisionHours?: number;
    inspectionCompletionHours?: number;
    acceptedOfferCheckoutHours?: number;
    returnWindowHours?: number;
    merchantReturnWindowHours?: number;
    defaultParcelDeliveryFeeAgorot?: number;
    defaultBankTransferFeeAgorot?: number;
    trustProxy?: boolean;
    trustedOrigins?: string[];
    dataDir?: string;
  };
}

export type DbUser = typeof users.$inferSelect;

export function readRuntimeInviteOnly(sqlite: Database.Database): boolean | null {
  const row = sqlite
    .prepare<[], { invite_only: number | null }>('SELECT invite_only FROM app_settings WHERE id = 1')
    .get();
  if (!row || row.invite_only === null || row.invite_only === undefined) return null;
  return row.invite_only === 1;
}

export function isInviteOnly(deps: Pick<AppDependencies, 'sqlite' | 'config'>): boolean {
  return readRuntimeInviteOnly(deps.sqlite) ?? Boolean(deps.config?.inviteOnly);
}

export function readRuntimeParcelDeliveryFeeAgorot(sqlite: Database.Database): number | null {
  const row = sqlite
    .prepare<[], { parcel_delivery_fee_agorot: number | null }>('SELECT parcel_delivery_fee_agorot FROM app_settings WHERE id = 1')
    .get();
  if (!row || row.parcel_delivery_fee_agorot === null || row.parcel_delivery_fee_agorot === undefined) return null;
  return row.parcel_delivery_fee_agorot;
}

export function resolveParcelDeliveryFeeAgorot(deps: Pick<AppDependencies, 'sqlite' | 'config'>): number {
  return (
    readRuntimeParcelDeliveryFeeAgorot(deps.sqlite) ??
    deps.config?.defaultParcelDeliveryFeeAgorot ??
    DEFAULT_PARCEL_DELIVERY_FEE_AGOROT
  );
}

export function resolveStorefrontTheme(sqlite: Database.Database): StorefrontTheme {
  const row = sqlite
    .prepare<[], { theme: StorefrontTheme | null }>('SELECT theme FROM app_settings WHERE id = 1')
    .get();
  return row?.theme ?? DEFAULT_STOREFRONT_THEME;
}

export function hasGoogleAccount(sqlite: Database.Database, userId: string): boolean {
  return Boolean(sqlite.prepare('SELECT 1 FROM google_accounts WHERE user_id = ?').get(userId));
}

export function isVerifiedAccount(sqlite: Database.Database, user: DbUser | null | undefined): boolean {
  return Boolean(user && (user.phoneVerified || (user.role === 'user' && hasGoogleAccount(sqlite, user.id))));
}

export function toAuthUserDto(user: DbUser, deps: AppDependencies) {
  const googleLinked = hasGoogleAccount(deps.sqlite, user.id);
  const hasPassword = Boolean(user.adminPasswordHash);
  return {
    ...(deps.config?.googleClientId && { googleLinked }),
    ...(user.role === 'admin' && { hasPassword }),
    id: user.id,
    aliasName: user.aliasName,
    area: user.area,
    role: user.role,
    phoneMasked: maskPhoneE164(user.phoneE164),
    phoneVerified: user.phoneVerified,
    accountVerified: Boolean(user.phoneVerified || (user.role === 'user' && googleLinked)),
    isAdultConfirmed: user.isAdultConfirmed,
    isApprovedMerchant: user.isApprovedMerchant,
    merchantApplicationStatus: user.merchantApplicationStatus,
    merchantDecisionNote: user.merchantDecisionNote,
    shopName: user.shopName,
    isFlagged: user.isFlagged,
    /** Admins with a linked Google account or local dev code do not have to choose a password. */
    needsPassword: Boolean(deps.config?.staffWhatsapp) && user.role === 'admin' && !hasPassword && !(user.phoneVerified && googleLinked),
  };
}

export function googleClientIdForRequest(c: Context, deps: AppDependencies): string | undefined {
  const configured = deps.config?.googleClientId;
  if (!configured) return undefined;
  const raw =
    (deps.config?.trustProxy ? c.req.header('x-forwarded-host') : undefined) ??
    c.req.header('host') ??
    new URL(c.req.url).host;
  const hop = raw.split(',').map((s) => s.trim()).filter(Boolean).at(-1) ?? '';
  const parsed = URL.parse(`http://${hop}`);
  if (!parsed || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    return undefined;
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!hostname || isIP(hostname) !== 0) return undefined;
  return configured;
}

export function pendingGoogleMeta(c: Context, deps: AppDependencies, googleClientId: string | undefined) {
  const token = getCookie(c, PENDING_GOOGLE_COOKIE);
  if (!token) return undefined;
  if (!googleClientId) {
    deletePendingGoogleLink(deps.sqlite, token);
    deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure: resolveCookieSecure(c, deps) });
    return undefined;
  }
  const pending = readPendingGoogleLink(deps.sqlite, token, (deps.now ?? (() => new Date()))());
  if (!pending) {
    deleteCookie(c, PENDING_GOOGLE_COOKIE, { path: '/api/auth', secure: resolveCookieSecure(c, deps) });
    return undefined;
  }
  return pending;
}

export function guestAuthMeta(c: Context, deps: AppDependencies) {
  const googleClientId = googleClientIdForRequest(c, deps);
  let pendingGoogle = pendingGoogleMeta(c, deps, googleClientId);
  const inviteOnly = isInviteOnly(deps);
  const now = (deps.now ?? (() => new Date()))();
  let inviteStatus: 'valid' | 'expired' | 'invalid' | undefined;
  if (inviteOnly) {
    const inviteHeader = c.req.header('X-Invitation')?.trim() ?? '';
    if (inviteHeader) {
      const access = invitationTokenAccess(deps.sqlite, inviteHeader, now);
      inviteStatus = access.ok ? 'valid' : access.reason === 'expired' ? 'expired' : 'invalid';
      if (inviteStatus === 'valid' && pendingGoogle?.mode === 'link') {
        if (upgradePendingGoogleToSignup(deps.sqlite, getCookie(c, PENDING_GOOGLE_COOKIE), now)) {
          pendingGoogle = { ...pendingGoogle, mode: 'signup' };
        }
      }
    }
  } else if (pendingGoogle?.mode === 'link') {
    if (upgradePendingGoogleToSignup(deps.sqlite, getCookie(c, PENDING_GOOGLE_COOKIE), now)) {
      pendingGoogle = { ...pendingGoogle, mode: 'signup' };
    }
  }
  return {
    user: null,
    theme: resolveStorefrontTheme(deps.sqlite),
    ...(googleClientId ? { googleClientId } : {}),
    ...(pendingGoogle ? { pendingGoogle } : {}),
    ...(inviteOnly ? { inviteOnly: true } : {}),
    ...(inviteStatus ? { inviteStatus } : {}),
  };
}

/** The server settings that the web app needs, sent together with the account. */
export function authConfigMeta(deps: AppDependencies, c?: Context) {
  const googleClientId = c ? googleClientIdForRequest(c, deps) : deps.config?.googleClientId;
  const inviteOnly = isInviteOnly(deps);
  return {
    theme: resolveStorefrontTheme(deps.sqlite),
    ...(googleClientId && { googleClientId }),
    ...(deps.config?.staffReceipts ? { staffReceipts: true } : {}),
    ...(deps.config?.pilotPayments ? { pilotPayments: deps.config.pilotPayments } : {}),
    ...(inviteOnly ? { inviteOnly: true } : {}),
    ...(deps.config?.staffWhatsapp ? { staffWhatsapp: deps.config.staffWhatsapp } : {}),
    ...(deps.config?.whatsappAppSecret ? { whatsappAutoVerify: true } : {}),
  };
}

export function resolveCookieSecure(c: Context, deps: AppDependencies): boolean {
  if (deps.config?.trustProxy) {
    const proto = c.req.header('x-forwarded-proto');
    if (proto) {
      const hops = proto
        .split(',')
        .map((hop) => hop.trim())
        .filter(Boolean);
      return hops.at(-1) === 'https';
    }
  }
  return c.req.url.startsWith('https://');
}

export function setSessionCookie(c: Context, deps: AppDependencies, rawToken: string): void {
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true, sameSite: 'Lax', path: '/', maxAge: SESSION_TTL_MS / 1000, secure: resolveCookieSecure(c, deps),
  });
}

export function resolveClientKey(
  c: { req: { header: (name: string) => string | undefined }; env?: unknown },
  deps: AppDependencies,
): string {
  if (deps.config?.trustProxy) {
    const hops = (c.req.header('x-forwarded-for') ?? '')
      .split(',')
      .map((hop) => hop.trim())
      .filter(Boolean);
    if (hops.length > 0) return hops[hops.length - 1]!;
    return 'local';
  }
  const remoteAddress = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)
    ?.incoming?.socket?.remoteAddress?.trim();
  return remoteAddress || 'local';
}

export function getAuthenticatedUser(c: Context, deps: AppDependencies): DbUser | null {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  const now = (deps.now ?? (() => new Date()))();
  return getUserBySessionToken(deps.db, token, now);
}

export function requireVerifiedPhone(c: Context, deps: AppDependencies): DbUser | Response {
  const user = getAuthenticatedUser(c, deps);
  if (!user || !isVerifiedAccount(deps.sqlite, user) || !user.isAdultConfirmed) {
    return c.json(
      {
        error: 'توثيق رقم الهاتف (+970 / +972) وتأكيد العمر 18+ مطلوبان لإتمام هذه العملية.',
        code: 'PHONE_VERIFICATION_REQUIRED',
      },
      403,
    );
  }
  return user;
}

export function requireStaff(c: Context, deps: AppDependencies): DbUser | Response {
  const user = getAuthenticatedUser(c, deps);
  if (!user) {
    return c.json({ error: 'يرجى تسجيل الدخول بحساب الإدارة أولاً.' }, 401);
  }
  if (!user.phoneVerified || !user.isAdultConfirmed) {
    return c.json(
      {
        error: 'توثيق رقم الهاتف وتأكيد العمر 18+ مطلوبان.',
        code: 'PHONE_VERIFICATION_REQUIRED',
      },
      403,
    );
  }
  if (user.role !== 'staff' && user.role !== 'admin') {
    return c.json({ error: 'هذه الصلاحية مخصصة لفريق الإدارة فقط.' }, 403);
  }
  return user;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function createCsrfOriginMiddleware(deps: AppDependencies): MiddlewareHandler {
  return async (c, next) => {
    if (!MUTATING_METHODS.has(c.req.method.toUpperCase()) || !c.req.path.startsWith('/api/')) {
      return next();
    }
    if (
      c.req.path === '/api/admin/maintenance/run' &&
      c.req.header('authorization')?.startsWith('Bearer ')
    ) {
      return next();
    }

    const trustedSet = new Set(deps.config?.trustedOrigins ?? []);
    const requestOrigin = new URL(c.req.url).origin;
    const allowedOrigins = new Set<string>([requestOrigin, ...trustedSet]);
    if (process.env.NODE_ENV !== 'production') {
      allowedOrigins.add('http://localhost:5173');
      allowedOrigins.add('http://127.0.0.1:5173');
    }

    const originHeader = c.req.header('origin');
    if (originHeader !== undefined) {
      let parsedOrigin: string;
      try {
        parsedOrigin = new URL(originHeader).origin;
      } catch {
        return c.json({ error: 'مصدر الطلب غير صالح.' }, 403);
      }
      if (!allowedOrigins.has(parsedOrigin)) {
        return c.json({ error: 'طلب مرفوض لعدم تطابق مصدر الحماية (CSRF).' }, 403);
      }
      return next();
    }

    const refererHeader = c.req.header('referer');
    if (refererHeader) {
      let refererOrigin: string;
      try {
        refererOrigin = new URL(refererHeader).origin;
      } catch {
        return c.json({ error: 'مرجع الطلب غير صالح.' }, 403);
      }
      if (!allowedOrigins.has(refererOrigin)) {
        return c.json({ error: 'طلب مرفوض لعدم تطابق مرجع الحماية (CSRF).' }, 403);
      }
      return next();
    }

    const secFetchSite = c.req.header('sec-fetch-site');
    if (secFetchSite === 'cross-site') {
      return c.json({ error: 'طلب غير مصرّح به عبر مصدر خارجي.' }, 403);
    }

    return next();
  };
}
