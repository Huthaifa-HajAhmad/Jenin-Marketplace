import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { palestinePhoneVariants, parsePalestinePhone } from '../../shared/arabic/normalize';
import type { PhoneVerificationProvider } from '../adapters/phone-verification';
import type { AppDb } from '../db/connection';
import { otpChallenges } from '../db/schema';
import { findPasswordAdmin } from './admin-password';
import { invitationAccess, invitationExpired, invitationRequired } from './invitations';
import { recordRateLimitHit } from './rate-limit';

const CODE_TTL_MS = 10 * 60 * 1000;
/** Staff may not see the WhatsApp message at once. The browser's proof cookie must live just as long. */
export const STAFF_REQUEST_TTL_MS = 30 * 60 * 1000;
const OTP_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const MAX_OTPS_PER_WINDOW = 5;
/** Higher, because many mobile customers share one internet address. */
const MAX_CLIENT_OTPS_PER_WINDOW = 30;
const MAX_PHONE_OTPS_PER_WINDOW = 20;

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function generateNumericCode(): string {
  return String(crypto.randomInt(100_000, 1_000_000));
}

export interface AuthServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  otpProvider: PhoneVerificationProvider;
  invitation?: string;
  authenticatedUserId?: string;
  staffWhatsapp?: string;
  clientKey?: string;
  now?: () => Date;
}

export function purgeExpiredAuth(sqlite: Database.Database, now: Date) {
  const cutoff = now.toISOString();
  sqlite.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(cutoff);
  sqlite.prepare('DELETE FROM otp_challenges WHERE expires_at <= ?').run(cutoff);
  sqlite.prepare('DELETE FROM pending_google_links WHERE expires_at <= ?').run(cutoff);
}

const tooManyRequests = {
  ok: false as const,
  status: 429 as const,
  error: 'تم طلب عدد كبير من رموز التحقق مؤخراً. انتظر بضع دقائق قبل إعادة المحاولة.',
};

/**
 * The limits for a visitor who shows no valid invitation while staff confirm numbers by hand. They
 * are counted before looking for an account, and they are the same for every number. Otherwise the
 * moment a number is refused would tell a stranger whether it belongs to a member.
 */
function withinVisitorLimits(deps: AuthServiceDeps, nationalNumber: string, nowMs: number): boolean {
  const client = deps.clientKey?.trim() || 'local';
  const isAllowed = (bucket: string, limit: number) => recordRateLimitHit(deps.sqlite, bucket, nowMs, OTP_RATE_LIMIT_WINDOW_MS, limit);
  return isAllowed(`p:${client}:${nationalNumber}`, MAX_OTPS_PER_WINDOW)
    && isAllowed(`visitor:${client}`, MAX_CLIENT_OTPS_PER_WINDOW)
    && isAllowed(`phone:${nationalNumber}`, MAX_PHONE_OTPS_PER_WINDOW);
}

/** The limit for one invitation or, on a server that sends codes itself, for one phone number. */
function withinCodeLimit(deps: AuthServiceDeps, phones: string[], invitationId: string | null, nowMs: number): boolean {
  const since = new Date(nowMs - OTP_RATE_LIMIT_WINDOW_MS).toISOString();
  const sent = invitationId
    ? deps.sqlite.prepare<unknown[], number>('SELECT COUNT(*) FROM otp_challenges WHERE invitation_id = ? AND created_at > ?')
        .pluck().get(invitationId, since)
    : deps.sqlite.prepare<unknown[], number>(`SELECT COUNT(*) FROM otp_challenges
        WHERE phone_e164 IN (${phones.map(() => '?').join(', ')}) AND invitation_id IS NULL AND created_at > ?`)
        .pluck().get(...phones, since);
  return (sent ?? 0) < MAX_OTPS_PER_WINDOW;
}

export async function requestPhoneOtp(deps: AuthServiceDeps, rawPhone: string) {
  const parsed = parsePalestinePhone(rawPhone);
  if (!parsed) {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'يرجى إدخال رقم هاتف فلسطيني صالح يبدأ بـ +970 أو +972 أو 059 / 056 / 052 / 050.',
    };
  }

  const now = (deps.now ?? (() => new Date()))();
  const nowMs = now.getTime();
  const access = deps.invitation === undefined ? undefined :
    invitationAccess(deps.sqlite, parsed.e164, deps.invitation, now, deps.authenticatedUserId);
  const invitationId = access?.id ?? null;
  const expiresAt = new Date(nowMs + (deps.staffWhatsapp ? STAFF_REQUEST_TTL_MS : CODE_TTL_MS)).toISOString();

  if (access && !access.allowed && access.expired) return invitationExpired;
  if (access && !access.allowed && !deps.staffWhatsapp) return invitationRequired;

  if (deps.authenticatedUserId) {
    const authUser = deps.sqlite
      .prepare<[string], { id: string; role: string; phone_verified: number }>(
        'SELECT id, role, phone_verified FROM users WHERE id = ?',
      )
      .get(deps.authenticatedUserId);
    if (authUser && authUser.role === 'user' && !authUser.phone_verified) {
      const variants = palestinePhoneVariants(parsed.e164);
      const conflict = deps.sqlite
        .prepare(
          `SELECT 1 FROM users u
           WHERE u.phone_e164 IN (${variants.map(() => '?').join(', ')})
             AND u.id <> ?
             AND (u.phone_verified = 1 OR u.role <> 'user' OR EXISTS (SELECT 1 FROM google_accounts g WHERE g.user_id = u.id))
           LIMIT 1`,
        )
        .get(...variants, authUser.id);
      if (conflict) {
        return { ok: false as const, status: 409 as const, error: 'هذا الرقم مرتبط بحساب آخر.' };
      }
    }
  }

  // No request is saved, so nobody can be asked to confirm one: only the password opens this account.
  if (findPasswordAdmin(deps.sqlite, parsed.e164, access !== undefined)) {
    return { ok: true as const, phoneE164: parsed.e164, passwordRequired: true as const };
  }

  purgeExpiredAuth(deps.sqlite, now);
  const isWithinLimits = deps.staffWhatsapp && access && !invitationId
    ? withinVisitorLimits(deps, parsed.nationalNumber, nowMs)
    : withinCodeLimit(deps, palestinePhoneVariants(parsed.e164), invitationId, nowMs);
  if (!isWithinLimits) return tooManyRequests;

  const challengeId = `otp_${crypto.randomUUID()}`;
  const code = deps.staffWhatsapp ? crypto.randomBytes(32).toString('hex') : generateNumericCode();
  // A stranger gets the same answer as a member, but nothing is saved, so staff never see the request.
  if (!access || access.allowed) {
    // Saved before waiting for the phone provider, so the request already counts.
    deps.db
      .insert(otpChallenges)
      .values({
        id: challengeId,
        phoneE164: parsed.e164,
        codeHash: sha256Hex(`${challengeId}:${code}`),
        invitationId,
        staffConfirmed: deps.staffWhatsapp ? 0 : null,
        attempts: 0,
        expiresAt,
        consumedAt: null,
        createdAt: now.toISOString(),
      })
      .run();
  }

  if (deps.staffWhatsapp) {
    return { ok: true as const, phoneE164: parsed.e164, expiresAt, reference: challengeId,
      browserProof: code, staffWhatsapp: deps.staffWhatsapp };
  }
  const dispatch = await deps.otpProvider.sendCode(parsed.e164, code);
  return {
    ok: true as const,
    phoneE164: parsed.e164,
    maskedDestination: dispatch.maskedDestination,
    provider: dispatch.provider,
    expiresAt,
    devCode: dispatch.devCode,
  };
}
