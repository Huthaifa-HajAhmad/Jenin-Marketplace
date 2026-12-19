import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { and, eq, gt } from 'drizzle-orm';
import { inspectChatMessage } from '../../domain/messaging/contact-filter';
import { parsePalestinePhone } from '../../shared/arabic/normalize';
import type { PhoneVerificationProvider } from '../adapters/phone-verification';
import type { AppDb } from '../db/connection';
import { otpChallenges, sessions, users } from '../db/schema';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const MAX_OTPS_PER_WINDOW = 5;
const MAX_OTP_ATTEMPTS = 5;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function generateNumericCode(): string {
  return String(crypto.randomInt(100_000, 1_000_000));
}

export interface AuthServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  otpProvider: PhoneVerificationProvider;
  now?: () => Date;
}

export function purgeExpiredAuth(sqlite: Database.Database, now: Date) {
  const cutoff = now.toISOString();
  sqlite.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(cutoff);
  sqlite.prepare('DELETE FROM otp_challenges WHERE expires_at <= ?').run(cutoff);
}

export async function requestPhoneOtp(deps: AuthServiceDeps, rawPhone: string) {
  const parsed = parsePalestinePhone(rawPhone);
  if (!parsed) {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'يرجى إدخال رقم هاتف فلسطيني صالح يبدأ بـ +970 أو +972 أو 059 / 056.',
    };
  }

  const now = (deps.now ?? (() => new Date()))();
  purgeExpiredAuth(deps.sqlite, now);
  const windowStartIso = new Date(now.getTime() - OTP_RATE_LIMIT_WINDOW_MS).toISOString();
  const recentRow = deps.sqlite
    .prepare(
      `SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_e164 = ? AND created_at > ?`,
    )
    .get(parsed.e164, windowStartIso) as { cnt: number };

  if ((recentRow?.cnt ?? 0) >= MAX_OTPS_PER_WINDOW) {
    return {
      ok: false as const,
      status: 429 as const,
      error: 'تم طلب عدد كبير من رموز التحقق مؤخراً. انتظر بضع دقائق قبل إعادة المحاولة.',
    };
  }

  const code = generateNumericCode();
  const challengeId = `otp_${crypto.randomUUID()}`;
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS).toISOString();

  const dispatch = await deps.otpProvider.sendCode(parsed.e164, code);

  deps.db
    .insert(otpChallenges)
    .values({
      id: challengeId,
      phoneE164: parsed.e164,
      codeHash: sha256Hex(`${challengeId}:${code}`),
      devPlainCode: dispatch.devCode ?? null,
      attempts: 0,
      expiresAt,
      consumedAt: null,
      createdAt: now.toISOString(),
    })
    .run();

  return {
    ok: true as const,
    phoneE164: parsed.e164,
    maskedDestination: dispatch.maskedDestination,
    provider: dispatch.provider,
    expiresAt,
    devCode: dispatch.devCode,
  };
}

export async function verifyPhoneOtp(
  deps: AuthServiceDeps,
  params: {
    phone: string;
    code: string;
    aliasName?: string;
    area?: string;
    isAdultConfirmed: boolean;
  },
) {
  const parsed = parsePalestinePhone(params.phone);
  if (!parsed) {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'رقم الهاتف غير صالح.',
    };
  }

  if (!params.isAdultConfirmed) {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'التسجيل والتعامل متاح للبالغين 18 عاماً فأكثر فقط.',
    };
  }

  if (params.aliasName && params.aliasName.trim()) {
    if (!inspectChatMessage(params.aliasName).allowed) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'لا يُسمح بوضع أرقام هاتف أو روابط أو وسائل تواصل خارجي في الاسم المستعار.',
      };
    }
  }
  if (params.area && params.area.trim()) {
    if (!inspectChatMessage(params.area).allowed) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'لا يُسمح بوضع أرقام هاتف أو روابط أو وسائل تواصل خارجي في اسم المنطقة.',
      };
    }
  }

  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const verifyTx = deps.sqlite.transaction(() => {
    const latest = deps.sqlite
      .prepare(
        `SELECT id, code_hash, attempts, expires_at, consumed_at
         FROM otp_challenges
         WHERE phone_e164 = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT 1`,
      )
      .get(parsed.e164) as
      | {
          id: string;
          code_hash: string;
          attempts: number;
          expires_at: string;
          consumed_at: string | null;
        }
      | undefined;

    if (!latest) {
      return { ok: false as const, status: 400 as const, error: 'لم يتم طلب رمز تحقق لهذا الرقم.' };
    }

    if (latest.consumed_at !== null) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'تم استخدام أحدث رمز تحقق مسبقاً. اطلب رمزاً جديداً.',
      };
    }

    if (latest.expires_at <= nowIso) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'انتهت صلاحية رمز التحقق. اطلب رمزاً جديداً.',
      };
    }

    if (latest.attempts >= MAX_OTP_ATTEMPTS) {
      return { ok: false as const, status: 429 as const, error: 'تم تجاوز عدد المحاولات المسموح بها.' };
    }

    const expectedHash = sha256Hex(`${latest.id}:${params.code}`);
    if (expectedHash !== latest.code_hash) {
      deps.sqlite
        .prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?')
        .run(latest.id);
      return { ok: false as const, status: 400 as const, error: 'رمز التحقق غير صحيح.' };
    }

    const consumed = deps.sqlite
      .prepare(
        `UPDATE otp_challenges
         SET consumed_at = ?
         WHERE id = ? AND consumed_at IS NULL AND attempts < ?`,
      )
      .run(nowIso, latest.id, MAX_OTP_ATTEMPTS);

    if (consumed.changes !== 1) {
      return { ok: false as const, status: 409 as const, error: 'تعذر استخدام رمز التحقق، اطلب رمزاً جديداً.' };
    }

    let user = deps.db.select().from(users).where(eq(users.phoneE164, parsed.e164)).get();
    if (!user) {
      const userId = `usr_${crypto.randomUUID()}`;
      const defaultAlias = params.aliasName?.trim() || `مستخدم ${parsed.e164.slice(-4)}`;
      deps.db
        .insert(users)
        .values({
          id: userId,
          phoneE164: parsed.e164,
          phoneVerified: true,
          isAdultConfirmed: true,
          role: 'user',
          aliasName: defaultAlias,
          area: params.area?.trim() || 'جنين',
          isApprovedMerchant: false,
          merchantApplicationStatus: 'none',
          isFlagged: false,
          completedSalesCount: 0,
          createdAt: nowIso,
        })
        .run();
      user = deps.db.select().from(users).where(eq(users.id, userId)).get()!;
    } else {
      deps.db
        .update(users)
        .set({
          phoneVerified: true,
          isAdultConfirmed: true,
          ...(params.aliasName?.trim() ? { aliasName: params.aliasName.trim() } : {}),
          ...(params.area?.trim() ? { area: params.area.trim() } : {}),
        })
        .where(eq(users.id, user.id))
        .run();
      user = deps.db.select().from(users).where(eq(users.id, user.id)).get()!;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const sessionExpires = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    deps.db
      .insert(sessions)
      .values({
        id: `ses_${crypto.randomUUID()}`,
        tokenHash: sha256Hex(rawToken),
        userId: user.id,
        expiresAt: sessionExpires,
        createdAt: nowIso,
      })
      .run();

    return {
      ok: true as const,
      rawToken,
      sessionExpires,
      user,
    };
  });

  return verifyTx.immediate();
}

export function getUserBySessionToken(db: AppDb, rawToken: string | undefined, now = new Date()) {
  if (!rawToken) return null;
  const nowIso = now.toISOString();
  const tokenHash = sha256Hex(rawToken);
  const row = db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, nowIso)))
    .get();
  return row?.user ?? null;
}

export function deleteSessionByToken(db: AppDb, rawToken: string | undefined): void {
  if (!rawToken) return;
  db.delete(sessions).where(eq(sessions.tokenHash, sha256Hex(rawToken))).run();
}
