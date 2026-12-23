import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { parsePalestinePhone, palestinePhoneVariants } from '../../shared/arabic/normalize';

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
