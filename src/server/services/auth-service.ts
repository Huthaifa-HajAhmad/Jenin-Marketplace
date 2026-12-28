import type Database from 'better-sqlite3';
import type { AppDb } from '../db/connection';
import crypto from 'node:crypto';
import { sha256Hex, type AuthServiceDeps } from './phone-requests';
export { requestPhoneOtp, purgeExpiredAuth } from './phone-requests';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { profileTextError } from './profile-service';
import { parsePalestinePhone, palestinePhoneVariants } from '../../shared/arabic/normalize';
import { sessions, users } from '../db/schema';
import { invitationAccess, invitationExpired, invitationRequired } from './invitations';
import { removePushSubscription } from './push-subscription-service';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export function createSession(db: AppDb, userId: string, now: Date) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const sessionExpires = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  db.insert(sessions).values({
    id: `ses_${crypto.randomUUID()}`, tokenHash: sha256Hex(rawToken), userId, expiresAt: sessionExpires, createdAt: now.toISOString(),
  }).run();
  return { rawToken, sessionExpires };
}

export async function verifyPhoneOtp(
  deps: AuthServiceDeps,
  params: {
    phone: string;
    code: string;
    aliasName?: string;
    area?: string;
    isAdultConfirmed?: boolean;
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

  const textError = profileTextError(params);
  if (textError) return { ok: false as const, status: 400 as const, error: textError };

  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  const verifyTx = deps.sqlite.transaction(() => {
    const access = deps.invitation === undefined ? undefined :
      invitationAccess(deps.sqlite, parsed.e164, deps.invitation, now, deps.authenticatedUserId);
    if (access && !access.allowed) {
      if (access.expired) return invitationExpired;
      if (deps.staffWhatsapp) {
        return { ok: false as const, status: 409 as const, error: 'بانتظار تأكيد الموظف لرقم الهاتف.' };
      }
      return invitationRequired;
    }

    type ChallengeRow = {
      id: string;
      code_hash: string;
      invitation_id: string | null;
      staff_confirmed: number | null;
      attempts: number;
      expires_at: string;
      consumed_at: string | null;
    };

    const phoneVariants = palestinePhoneVariants(parsed.e164);
    const phonePlaceholders = phoneVariants.map(() => '?').join(', ');

    let latest: ChallengeRow | undefined;
    if (deps.staffWhatsapp && !access?.id && deps.invitation !== undefined) {
      // Match returning-member staffWhatsapp challenges by browserProof hash so spoofed
      // unauthenticated requests cannot hijack or invalidate another browser's in-flight login.
      const candidates = deps.sqlite
        .prepare(
          `SELECT id, staff_confirmed, invitation_id, code_hash, attempts, expires_at, consumed_at
           FROM otp_challenges
           WHERE phone_e164 IN (${phonePlaceholders}) AND invitation_id IS NULL
           ORDER BY created_at DESC, rowid DESC
           LIMIT 25`,
        )
        .all(...phoneVariants) as ChallengeRow[];
      latest = candidates.find((row) => hashesEqual(sha256Hex(`${row.id}:${params.code}`), row.code_hash));
      if (!latest) {
        return { ok: false as const, status: 409 as const, error: 'بانتظار تأكيد الموظف لرقم الهاتف.' };
      }
    } else if (access?.id) {
      latest = deps.sqlite
        .prepare(
          `SELECT id, staff_confirmed, invitation_id, code_hash, attempts, expires_at, consumed_at
           FROM otp_challenges
           WHERE phone_e164 IN (${phonePlaceholders}) AND invitation_id = ?
           ORDER BY created_at DESC, rowid DESC
           LIMIT 1`,
        )
        .get(...phoneVariants, access.id) as ChallengeRow | undefined;
      if (!latest) {
        const otherInviteChallenge = deps.sqlite
          .prepare(`SELECT 1 FROM otp_challenges WHERE phone_e164 IN (${phonePlaceholders}) LIMIT 1`)
          .get(...phoneVariants);
        if (otherInviteChallenge) return invitationRequired;
      }
    } else {
      latest = deps.sqlite
        .prepare(
          `SELECT id, staff_confirmed, invitation_id, code_hash, attempts, expires_at, consumed_at
           FROM otp_challenges
           WHERE phone_e164 IN (${phonePlaceholders}) AND invitation_id IS NULL
           ORDER BY created_at DESC, rowid DESC
           LIMIT 1`,
        )
        .get(...phoneVariants) as ChallengeRow | undefined;
    }

    if (!latest) {
      return { ok: false as const, status: 400 as const, error: 'لم يتم طلب رمز تحقق لهذا الرقم.' };
    }

    if (latest.invitation_id !== (access?.id ?? null)) return invitationRequired;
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

    if (latest.staff_confirmed !== (deps.staffWhatsapp ? 1 : null)) {
      return { ok: false as const, status: 409 as const, error: 'بانتظار تأكيد الموظف لرقم الهاتف.' };
    }
    const expectedHash = sha256Hex(`${latest.id}:${params.code}`);
    if (!hashesEqual(expectedHash, latest.code_hash)) {
      deps.sqlite
        .prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?')
        .run(latest.id);
      return { ok: false as const, status: 400 as const, error: 'رمز التحقق غير صحيح.' };
    }

    const authUser = deps.authenticatedUserId
      ? deps.db.select().from(users).where(eq(users.id, deps.authenticatedUserId)).get()
      : undefined;
    const isVerifyingOwnGooglePhone = Boolean(authUser && authUser.role === 'user' && !authUser.phoneVerified);
    let user = isVerifyingOwnGooglePhone
      ? authUser
      : deps.db.select().from(users).where(inArray(users.phoneE164, phoneVariants)).get();

    if (isVerifyingOwnGooglePhone && authUser) {
      const others = deps.db.select().from(users).where(inArray(users.phoneE164, phoneVariants)).all()
        .filter((row) => row.id !== authUser.id);
      for (const other of others) {
        const otherHasGoogle = Boolean(
          deps.sqlite.prepare('SELECT 1 FROM google_accounts WHERE user_id = ?').get(other.id),
        );
        if (other.phoneVerified || other.role !== 'user' || otherHasGoogle) {
          return { ok: false as const, status: 409 as const, error: 'هذا الرقم مرتبط بحساب آخر.' };
        }
      }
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

    if (isVerifyingOwnGooglePhone && authUser) {
      const others = deps.db.select().from(users).where(inArray(users.phoneE164, phoneVariants)).all()
        .filter((row) => row.id !== authUser.id);
      for (const other of others) {
        deps.sqlite.prepare("UPDATE users SET phone_e164 = 'unverified-' || id WHERE id = ?").run(other.id);
      }
    } else if (user && user.role === 'user' && !user.phoneVerified && deps.authenticatedUserId !== user.id) {
      deps.sqlite.prepare("UPDATE users SET phone_e164 = 'unverified-' || id WHERE id = ?").run(user.id);
      user = undefined;
    }
    if (!user) {
      const userId = `usr_${crypto.randomUUID()}`;
      const defaultAlias = params.aliasName?.trim() || `مستخدم ${parsed.e164.slice(-4)}`;
      deps.db
        .insert(users)
        .values({
          id: userId,
          phoneE164: parsed.e164,
          phoneVerified: true,
          isAdultConfirmed: params.isAdultConfirmed === true,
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
          ...(isVerifyingOwnGooglePhone ? { phoneE164: parsed.e164 } : {}),
          phoneVerified: true,
          ...(params.isAdultConfirmed ? { isAdultConfirmed: true } : {}),
          ...(params.aliasName?.trim() ? { aliasName: params.aliasName.trim() } : {}),
          ...(params.area?.trim() ? { area: params.area.trim() } : {}),
        })
        .where(eq(users.id, user.id))
        .run();
      user = deps.db.select().from(users).where(eq(users.id, user.id)).get()!;
    }

    if (access?.id) {
      deps.sqlite.prepare(
        'UPDATE pilot_invitations SET user_id = ?, token_hash = NULL, used_at = ?, expires_at = NULL WHERE id = ?',
      ).run(user.id, nowIso, access.id);
    }
    return { ok: true as const, ...createSession(deps.db, user.id, now), user };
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

/**
 * Signs a device out. Its push subscription is removed in the same transaction (a group
 * of changes that all happen or none do), so a failed sign-out keeps both.
 */
export function endSession(
  { db, sqlite }: { db: AppDb; sqlite: Database.Database },
  rawToken: string | undefined,
  pushEndpoint: string | undefined,
): void {
  if (!rawToken) return;
  const thisSession = eq(sessions.tokenHash, sha256Hex(rawToken));
  sqlite.transaction(() => {
    // An expired session still says whose device this is, so it is not filtered out here.
    const session = db.select({ userId: sessions.userId }).from(sessions).where(thisSession).get();
    if (session && pushEndpoint) removePushSubscription(sqlite, session.userId, pushEndpoint);
    db.delete(sessions).where(thisSession).run();
  }).immediate();
}
