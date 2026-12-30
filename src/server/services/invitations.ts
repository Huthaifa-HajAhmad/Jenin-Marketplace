import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { parsePalestinePhone, palestinePhoneVariants } from '../../shared/arabic/normalize';
import type { AdminInvitationRow } from '../../shared/contracts/api';
import { maskPhoneE164 } from '../adapters/phone-verification';
import { endSignIns, ensureInvited } from './admins';

export const INVITATION_TTL_DAYS = 7;

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function issueInvite(sqlite: Database.Database, note?: string | null, now = new Date()) {
  const id = randomUUID();
  const token = randomBytes(32).toString('hex');
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const cleanNote = note?.trim() || null;
  sqlite
    .prepare(
      'INSERT INTO pilot_invitations (id, token_hash, note, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(id, digest(token), cleanNote, createdAt, expiresAt);
  return { id, token, expiresAt };
}

export function revokeInvite(sqlite: Database.Database, id: string, now = new Date()) {
  const nowIso = now.toISOString();
  return sqlite.transaction(() => {
    sqlite.prepare(`DELETE FROM sessions WHERE user_id IN
      (SELECT user_id FROM pilot_invitations WHERE id = ? AND user_id IS NOT NULL)`).run(id);
    // Nobody answers for these listings any more. Orders that already exist stay open for staff.
    sqlite.prepare(`UPDATE listings SET moderation_status = 'archived', archive_reason = 'member_removed', updated_at = ?
      WHERE moderation_status IN ('active', 'pending_review')
        AND seller_id = (SELECT user_id FROM pilot_invitations WHERE id = ?)`).run(nowIso, id);
    return sqlite.prepare(
      `UPDATE pilot_invitations
       SET revoked_at = ?, token_hash = NULL, user_id = NULL
       WHERE id = ? AND revoked_at IS NULL`,
    ).run(nowIso, id).changes;
  }).immediate();
}

export function listInvitations(sqlite: Database.Database, now = new Date()): AdminInvitationRow[] {
  const nowIso = now.toISOString();
  const rows = sqlite.prepare(`
    SELECT
      i.id,
      i.note,
      i.created_at AS createdAt,
      i.expires_at AS expiresAt,
      i.used_at AS usedAt,
      i.revoked_at AS revokedAt,
      i.user_id AS userId,
      u.alias_name AS claimedAlias,
      u.phone_e164 AS claimedPhoneE164
    FROM pilot_invitations i
    LEFT JOIN users u ON u.id = i.user_id
    ORDER BY COALESCE(i.created_at, '') DESC, i.rowid DESC
  `).all() as Array<{
    id: string;
    note: string | null;
    createdAt: string | null;
    expiresAt: string | null;
    usedAt: string | null;
    revokedAt: string | null;
    userId: string | null;
    claimedAlias: string | null;
    claimedPhoneE164: string | null;
  }>;

  return rows.map((r) => {
    let status: AdminInvitationRow['status'];
    if (r.revokedAt) {
      status = 'revoked';
    } else if (r.usedAt || r.userId) {
      status = 'used';
    } else if (r.expiresAt && r.expiresAt <= nowIso) {
      status = 'expired';
    } else {
      status = 'active';
    }
    const claimedPhoneMasked = r.claimedPhoneE164
      ? r.claimedPhoneE164.startsWith('deleted-')
        ? 'حساب محذوف'
        : maskPhoneE164(r.claimedPhoneE164)
      : null;

    return {
      id: r.id,
      note: r.note,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      usedAt: r.usedAt,
      revokedAt: r.revokedAt,
      status,
      claimedAlias: r.claimedAlias,
      claimedPhoneMasked,
    };
  });
}

export interface InviteLookupResult {
  userId: string;
  role: string;
  aliasName: string;
  phoneE164: string;
  invitationId: string | null;
}

export function lookupInvite(sqlite: Database.Database, rawPhone: string): InviteLookupResult | null {
  const variants = palestinePhoneVariants(rawPhone);
  if (variants.length === 0) return null;
  const placeholders = variants.map(() => '?').join(', ');
  const row = sqlite.prepare(`
    SELECT u.id AS userId, u.role, u.alias_name AS aliasName, u.phone_e164 AS phoneE164,
           i.id AS invitationId
    FROM users u
    LEFT JOIN pilot_invitations i ON i.user_id = u.id
    WHERE u.phone_e164 IN (${placeholders})
    LIMIT 1
  `).get(...variants) as InviteLookupResult | undefined;
  return row ?? null;
}

export function invitationTokenAccess(sqlite: Database.Database, token: string, now = new Date()) {
  const cleanToken = token.trim();
  if (!cleanToken) return { ok: false as const, reason: 'missing' as const };
  const row = sqlite.prepare<[string], { id: string; expires_at: string | null; revoked_at: string | null }>(
    'SELECT id, expires_at, revoked_at FROM pilot_invitations WHERE token_hash = ?',
  ).get(digest(cleanToken));
  if (row && !row.revoked_at && row.expires_at && row.expires_at <= now.toISOString()) {
    return { ok: false as const, reason: 'expired' as const };
  }
  if (!row || row.revoked_at) return { ok: false as const, reason: 'invalid' as const };
  return { ok: true as const, id: row.id };
}

export function invitationAccess(
  sqlite: Database.Database,
  phone: string,
  token: string,
  now = new Date(),
  authenticatedUserId?: string,
) {
  if (authenticatedUserId) {
    const ownAccess = sqlite.prepare(`SELECT 1 FROM users u
      WHERE u.id = ?
        AND u.role = 'user'
        AND u.phone_verified = 0
        AND EXISTS (SELECT 1 FROM google_accounts g WHERE g.user_id = u.id)
        AND EXISTS (SELECT 1 FROM pilot_invitations i WHERE i.user_id = u.id AND i.revoked_at IS NULL)`).get(authenticatedUserId);
    if (ownAccess) return { allowed: true as const };
  }
  const cleanToken = token.trim();
  const row = cleanToken
    ? sqlite.prepare<[string], { id: string; expires_at: string | null; revoked_at: string | null }>(
        'SELECT id, expires_at, revoked_at FROM pilot_invitations WHERE token_hash = ?',
      ).get(digest(cleanToken))
    : undefined;
  if (row && !row.revoked_at && row.expires_at && row.expires_at <= now.toISOString()) {
    return { allowed: false as const, expired: true as const };
  }
  const variants = palestinePhoneVariants(phone);
  const placeholders = variants.map(() => '?').join(', ');
  const member = variants.length > 0
    ? sqlite.prepare(`SELECT 1 FROM pilot_invitations i
        JOIN users u ON u.id = i.user_id
        WHERE u.phone_e164 IN (${placeholders})
          AND (u.phone_verified = 1 OR u.role <> 'user' OR u.id = ?)
          AND i.revoked_at IS NULL`).get(...variants, authenticatedUserId ?? '')
    : undefined;
  if (member) return { allowed: true as const };
  if (!row || row.revoked_at) return { allowed: false as const, expired: false as const };
  return { allowed: true as const, id: row.id };
}

export const invitationRequired = {
  ok: false, status: 403, error: 'الدخول بدعوة فقط. افتح رابط الدعوة للمتابعة.',
} as const;

export const invitationExpired = {
  ok: false, status: 410, error: 'انتهت صلاحية رابط الدعوة (7 أيام). اطلب رابط دعوة جديداً من الإدارة.',
} as const;

export function ensureBootstrapAdmin(sqlite: Database.Database, rawAdminPhone: string, nowIso: string) {
  const parsed = parsePalestinePhone(rawAdminPhone);
  if (!parsed) throw new Error('ADMIN_PHONE — Expected a valid +970 or +972 Palestinian phone number');
  const variants = palestinePhoneVariants(parsed.e164);
  const placeholders = variants.map(() => '?').join(', ');
  return sqlite.transaction(() => {
    const existing = sqlite
      .prepare(`SELECT id, role, phone_verified FROM users WHERE phone_e164 IN (${placeholders}) ORDER BY CASE WHEN phone_e164 = ? THEN 0 ELSE 1 END LIMIT 1`)
      .get(...variants, parsed.e164) as { id: string; role: string; phone_verified: number } | undefined;
    let userId: string;
    if (existing) {
      userId = existing.id;
      sqlite.prepare('UPDATE users SET role = ?, phone_verified = 1, is_adult_confirmed = 1 WHERE id = ?')
        .run('admin', userId);
      if (!existing.phone_verified) {
        sqlite.prepare('DELETE FROM google_accounts WHERE user_id = ?').run(userId);
      }
      if (existing.role !== 'admin') endSignIns(sqlite, userId);
    } else {
      userId = `usr_${randomUUID()}`;
      sqlite.prepare(`INSERT INTO users
        (id, phone_e164, phone_verified, is_adult_confirmed, role, alias_name, area, created_at)
        VALUES (?, ?, 1, 1, 'admin', ?, ?, ?)`)
        .run(userId, parsed.e164, 'إدارة سوق جنين', 'جنين', nowIso);
    }
    ensureInvited(sqlite, userId, 'مشرف النظام الأول', nowIso);
    return { userId, phoneE164: parsed.e164 };
  }).immediate();
}

export function listRecentPhoneConfirmations(sqlite: Database.Database, limit = 10) {
  const rows = sqlite.prepare(`
    SELECT id, challenge_id AS challengeId, phone_e164, staff_actor AS staffActor,
           evidence_note AS evidenceNote, confirmed_at AS confirmedAt
    FROM phone_confirmation_audit
    ORDER BY confirmed_at DESC, rowid DESC
    LIMIT ?
  `).all(limit) as Array<{
    id: string;
    challengeId: string;
    phone_e164: string;
    staffActor: string;
    evidenceNote: string | null;
    confirmedAt: string;
  }>;
  return rows.map(({ phone_e164, ...rest }) => ({
    ...rest,
    phoneMasked: phone_e164.startsWith('deleted-') ? 'حساب محذوف' : maskPhoneE164(phone_e164),
  }));
}
