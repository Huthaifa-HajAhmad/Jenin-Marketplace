import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { parsePalestinePhone, palestinePhoneVariants } from '../../shared/arabic/normalize';
import type { PendingPhoneRequest } from '../../shared/contracts/api';

export function confirmSender(
  sqlite: Database.Database,
  reference: string,
  sender: string,
  now: Date,
  audit?: { actor?: string; note?: string },
) {
  const phone = parsePalestinePhone(sender);
  if (!phone) return false;
  const variants = palestinePhoneVariants(phone.e164);
  const placeholders = variants.map(() => '?').join(', ');
  const nowIso = now.toISOString();
  const tx = sqlite.transaction(() => {
    // Invitation-bound challenges allow only the newest challenge for that invitation+phone;
    // returning-member challenges (invitation_id IS NULL) are matched by exact UUID reference so
    // unauthenticated requests cannot supersede an in-flight confirmation.
    // Match across +970 / +972 variants because users and WhatsApp frequently differ on prefix.
    const changed = sqlite.prepare(`UPDATE otp_challenges SET staff_confirmed = 1
      WHERE id = ? AND phone_e164 IN (${placeholders}) AND staff_confirmed = 0 AND consumed_at IS NULL AND expires_at > ?
        AND (
          invitation_id IS NULL
          OR id = (
            SELECT id FROM otp_challenges AS newer
            WHERE newer.phone_e164 IN (${placeholders}) AND newer.invitation_id = otp_challenges.invitation_id
            ORDER BY newer.created_at DESC, newer.rowid DESC LIMIT 1
          )
        )`)
      .run(reference, ...variants, nowIso, ...variants).changes;
    if (changed !== 1) return false;
    const actor = audit?.actor?.trim() || 'staff-cli';
    const note = audit?.note?.trim() || null;
    sqlite.prepare(`INSERT INTO phone_confirmation_audit
      (id, challenge_id, phone_e164, staff_actor, evidence_note, confirmed_at)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .run(`pca_${crypto.randomUUID()}`, reference, phone.e164, actor, note, nowIso);
    return true;
  });
  return tx.immediate();
}

/** Whoever confirms a number can let its owner in, so only an admin may do that for an admin. */
export function isAdminPhone(sqlite: Database.Database, rawPhone: string): boolean {
  const variants = palestinePhoneVariants(parsePalestinePhone(rawPhone)?.e164 ?? '');
  return sqlite.prepare(`SELECT 1 FROM users WHERE role = 'admin' AND phone_e164 IN (${variants.map(() => '?').join(', ')})`)
    .get(...variants) !== undefined;
}

export function isInvitedAdminPhone(sqlite: Database.Database, rawPhone: string, isInviteOnly: boolean): boolean {
  const variants = palestinePhoneVariants(parsePalestinePhone(rawPhone)?.e164 ?? '');
  if (variants.length === 0) return false;
  return sqlite.prepare(`
    SELECT 1 FROM users
    WHERE role = 'admin' AND phone_e164 IN (${variants.map(() => '?').join(', ')})
      ${isInviteOnly ? 'AND EXISTS (SELECT 1 FROM pilot_invitations i WHERE i.user_id = users.id AND i.revoked_at IS NULL)' : ''}
  `).get(...variants) !== undefined;
}

/**
 * Every request that `confirmSender` would accept now, oldest first. For an invitation that is
 * only the newest request of each phone. The last nine digits identify the phone, because
 * +970 and +972 can both be written before the same number.
 */
export function listPendingPhoneRequests(sqlite: Database.Database, now: Date): PendingPhoneRequest[] {
  const rows = sqlite.prepare<[string], Omit<PendingPhoneRequest, 'isMember' | 'isAdmin'> & { isMember: 0 | 1; isAdmin: 0 | 1 }>(`
    SELECT c.id AS reference, c.phone_e164 AS phoneE164, c.created_at AS createdAt, c.expires_at AS expiresAt,
      COALESCE(u.alias_name, i.note) AS name, u.id IS NOT NULL AS isMember,
      COALESCE(u.role = 'admin', 0) AS isAdmin
    FROM otp_challenges c
    LEFT JOIN users u ON u.id = (
      SELECT id FROM users
      WHERE substr(phone_e164, -9) = substr(c.phone_e164, -9)
        AND (phone_verified = 1 OR role <> 'user')
      LIMIT 1
    )
    LEFT JOIN pilot_invitations i ON i.id = c.invitation_id
    WHERE c.staff_confirmed = 0 AND c.consumed_at IS NULL AND c.expires_at > ?
      AND NOT EXISTS (
        SELECT 1 FROM otp_challenges newer
        WHERE newer.invitation_id = c.invitation_id
          AND substr(newer.phone_e164, -9) = substr(c.phone_e164, -9)
          AND (newer.created_at, newer.rowid) > (c.created_at, c.rowid)
      )
    ORDER BY c.created_at, c.rowid
  `).all(now.toISOString());
  return rows.map((row) => ({ ...row, isMember: row.isMember === 1, isAdmin: row.isAdmin === 1 }));
}
