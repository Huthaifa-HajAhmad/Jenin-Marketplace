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
const MAX_CLIENT_OTPS_PER_WINDOW = 10;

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
  staffWhatsapp?: string;
  clientKey?: string;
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
      error: 'يرجى إدخال رقم هاتف فلسطيني صالح يبدأ بـ +970 أو +972 أو 059 / 056 / 052 / 050.',
    };
  }

  const variants = palestinePhoneVariants(parsed.e164);
  const phoneTargets = variants.length > 0 ? variants : [parsed.e164];
  const variantPlaceholders = phoneTargets.map(() => '?').join(', ');
  const now = (deps.now ?? (() => new Date()))();
  const nowMs = now.getTime();
  const access = deps.invitation === undefined ? undefined :
    invitationAccess(deps.sqlite, parsed.e164, deps.invitation, now);
  const expiresAt = new Date(nowMs + (deps.staffWhatsapp ? STAFF_REQUEST_TTL_MS : CODE_TTL_MS)).toISOString();

  if (access && !access.allowed) {
    if (access.expired) {
      return invitationExpired;
    }
    // In staffWhatsapp mode, return a uniform response shape with no DB write to avoid member enumeration.
    if (deps.staffWhatsapp) {
      const clientBucket = deps.clientKey?.trim() || 'local';
      const withinPhoneLimit = recordRateLimitHit(deps.sqlite, `p:${clientBucket}:${parsed.nationalNumber}`, nowMs, OTP_RATE_LIMIT_WINDOW_MS, MAX_OTPS_PER_WINDOW);
      const withinDecoyLimit = recordRateLimitHit(deps.sqlite, `decoy:${clientBucket}`, nowMs, OTP_RATE_LIMIT_WINDOW_MS, MAX_CLIENT_OTPS_PER_WINDOW);
      if (!withinPhoneLimit || !withinDecoyLimit) {
        return {
          ok: false as const,
          status: 429 as const,
          error: 'تم طلب عدد كبير من رموز التحقق مؤخراً. انتظر بضع دقائق قبل إعادة المحاولة.',
        };
      }
      return {
        ok: true as const,
        phoneE164: parsed.e164,
        expiresAt,
        reference: `otp_${crypto.randomUUID()}`,
        browserProof: crypto.randomBytes(32).toString('hex'),
        staffWhatsapp: deps.staffWhatsapp,
      };
    }
    return invitationRequired;
  }

  // No request is saved, so nobody can be asked to confirm one: only the password opens this account.
  if (findPasswordAdmin(deps.sqlite, parsed.e164, access !== undefined)) {
    return { ok: true as const, phoneE164: parsed.e164, passwordRequired: true as const };
  }

  purgeExpiredAuth(deps.sqlite, now);
  const windowStartIso = new Date(nowMs - OTP_RATE_LIMIT_WINDOW_MS).toISOString();

  if (deps.staffWhatsapp && !access?.id && deps.invitation !== undefined) {
    // Returning members without an invite header are rate-limited per client+phone
    // (isolated from uninvited decoys) plus a higher DB-backed ceiling per phone.
    const clientBucket = deps.clientKey?.trim() || 'local';
    const phoneTotalRow = deps.sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_e164 IN (${variantPlaceholders}) AND created_at > ?`)
      .get(...phoneTargets, windowStartIso) as { cnt: number };
    if (
      (phoneTotalRow?.cnt ?? 0) >= 20 ||
      !recordRateLimitHit(deps.sqlite, `p:${clientBucket}:${parsed.nationalNumber}`, nowMs, OTP_RATE_LIMIT_WINDOW_MS, MAX_OTPS_PER_WINDOW)
    ) {
      return {
        ok: false as const,
        status: 429 as const,
        error: 'تم طلب عدد كبير من رموز التحقق مؤخراً. انتظر بضع دقائق قبل إعادة المحاولة.',
      };
    }
  } else {
    const recentRow = access?.id
      ? (deps.sqlite
          .prepare(
            `SELECT COUNT(*) AS cnt FROM otp_challenges
             WHERE invitation_id = ? AND created_at > ?`,
          )
          .get(access.id, windowStartIso) as { cnt: number })
      : (deps.sqlite
          .prepare(
            `SELECT COUNT(*) AS cnt FROM otp_challenges
             WHERE phone_e164 IN (${variantPlaceholders}) AND invitation_id IS NULL AND created_at > ?`,
          )
          .get(...phoneTargets, windowStartIso) as { cnt: number });

    if ((recentRow?.cnt ?? 0) >= MAX_OTPS_PER_WINDOW) {
      return {
        ok: false as const,
        status: 429 as const,
        error: 'تم طلب عدد كبير من رموز التحقق مؤخراً. انتظر بضع دقائق قبل إعادة المحاولة.',
      };
    }
  }

  const code = deps.staffWhatsapp ? crypto.randomBytes(32).toString('hex') : generateNumericCode();
  const challengeId = `otp_${crypto.randomUUID()}`;

  // Count the request before waiting for the phone provider.
  deps.db
    .insert(otpChallenges)
    .values({
      id: challengeId,
      phoneE164: parsed.e164,
      codeHash: sha256Hex(`${challengeId}:${code}`),
      invitationId: access?.id ?? null,
      staffConfirmed: deps.staffWhatsapp ? 0 : null,
      attempts: 0,
      expiresAt,
      consumedAt: null,
      createdAt: now.toISOString(),
    })
    .run();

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
