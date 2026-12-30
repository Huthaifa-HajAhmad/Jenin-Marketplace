import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { isSamePalestinePhone, palestinePhoneVariants } from '../../shared/arabic/normalize';
import type { AdminMember } from '../../shared/contracts/admins';

type AdminRow = Pick<AdminMember, 'id' | 'name' | 'phoneE164'> & { hasPassword: 0 | 1 };

function findByPhone(sqlite: Database.Database, phoneE164: string) {
  const variants = palestinePhoneVariants(phoneE164);
  return sqlite.prepare<string[], { id: string; role: string; phone_verified: number }>(
    `SELECT id, role, phone_verified FROM users WHERE phone_e164 IN (${variants.map(() => '?').join(', ')})
     ORDER BY CASE WHEN phone_e164 = ? THEN 0 ELSE 1 END LIMIT 1`,
  ).get(...variants, phoneE164);
}

/** Without an invitation record, an invite-only server would not let the account sign in. */
export function ensureInvited(sqlite: Database.Database, userId: string, note: string, nowIso: string) {
  if (sqlite.prepare('SELECT 1 FROM pilot_invitations WHERE user_id = ?').get(userId)) return;
  sqlite.prepare(
    'INSERT INTO pilot_invitations (id, token_hash, user_id, note, created_at, used_at) VALUES (?, NULL, ?, ?, ?, ?)',
  ).run(randomUUID(), userId, note, nowIso, nowIso);
}

/**
 * Ends every session of this account and drops its waiting sign-in requests, except the session
 * with this token hash. A member may have been let in by staff, which is not enough for an admin.
 */
export function endSignIns(sqlite: Database.Database, userId: string, keepTokenHash = '') {
  sqlite.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, keepTokenHash);
  // The last nine digits are the phone number without the country code, which can be +970 or +972.
  sqlite.prepare(`DELETE FROM otp_challenges
    WHERE substr(phone_e164, -9) = (SELECT substr(phone_e164, -9) FROM users WHERE id = ?)`).run(userId);
}

export function listAdmins(sqlite: Database.Database, viewerId: string, primaryPhone: string | undefined): AdminMember[] {
  return sqlite.prepare<[], AdminRow>(
    `SELECT id, alias_name AS name, phone_e164 AS phoneE164, admin_password_hash IS NOT NULL AS hasPassword
     FROM users WHERE role = 'admin' ORDER BY created_at, rowid`,
  ).all().map((admin) => ({
    ...admin,
    hasPassword: admin.hasPassword === 1,
    isYou: admin.id === viewerId,
    isPrimary: primaryPhone !== undefined && isSamePalestinePhone(admin.phoneE164, primaryPhone),
  }));
}

/**
 * Makes this number an admin. A member is signed out and an admin confirms their next sign-in. A new number gets an account that still has to prove the phone and
 * confirm the age at its first sign-in. Returns false when the number is already an admin.
 */
export function addAdmin(sqlite: Database.Database, { phone, name }: { phone: string; name: string }, nowIso: string): boolean {
  return sqlite.transaction(() => {
    const existing = findByPhone(sqlite, phone);
    if (existing?.role === 'admin') return false;
    const userId = existing?.id ?? `usr_${randomUUID()}`;
    if (existing) {
      sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(userId);
      if (!existing.phone_verified) {
        sqlite.prepare('DELETE FROM google_accounts WHERE user_id = ?').run(userId);
      }
      endSignIns(sqlite, userId);
    } else {
      sqlite.prepare(`INSERT INTO users
        (id, phone_e164, phone_verified, is_adult_confirmed, role, alias_name, area, created_at)
        VALUES (?, ?, 0, 0, 'admin', ?, 'جنين', ?)`).run(userId, phone, name, nowIso);
    }
    ensureInvited(sqlite, userId, 'أُضيف مديراً من لوحة الإدارة', nowIso);
    return true;
  }).immediate();
}

/** Turns an admin back into a normal member, who has no password. The role is read on every request, so it works at once. */
export function removeAdmin(sqlite: Database.Database, id: string) {
  sqlite.prepare("UPDATE users SET role = 'user', admin_password_hash = NULL WHERE id = ?").run(id);
}
