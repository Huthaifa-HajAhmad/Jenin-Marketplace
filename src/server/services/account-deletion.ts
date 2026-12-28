import { palestinePhoneVariants } from '../../shared/arabic/normalize';
import { expireStaleHolds } from './inventory-service';
import type Database from 'better-sqlite3';

// Keep the internal user ID for transaction history. Deleting the row would cascade to orders.
const pending = `
  SELECT 1 FROM orders WHERE @id IN (buyer_id,seller_id) AND
    (status NOT IN ('completed','cancelled') OR is_disputed=1 OR
     (status='completed' AND payment_status <> 'refunded' AND (handed_over_at IS NULL OR
      julianday(handed_over_at) + return_window_hours / 24.0 > julianday(@now))))
  UNION ALL SELECT 1 FROM dispute_cases WHERE @id IN (buyer_id,seller_id)
    AND (status NOT IN ('decided','mutual_agreement','final_closed') OR refund_processing_status='pending_cash_refund')
  UNION ALL SELECT 1 FROM dispute_holds WHERE seller_id=@id AND status='active'
  UNION ALL SELECT 1 FROM weekly_settlements WHERE seller_id=@id AND status='ready'
  UNION ALL SELECT 1 FROM ledger_entries e WHERE seller_id=@id AND entry_type <> 'payout_disbursed' AND NOT EXISTS
    (SELECT 1 FROM settlement_allocations a WHERE a.ledger_entry_id=e.id AND a.status='active')
  UNION ALL SELECT 1 FROM inspection_requests WHERE @id IN (requester_id,seller_id)
    AND (status IN ('confirmed_reserved','report_ready') OR
      (requester_id=@id AND fee_payer='requester' AND fee_collection_status='pending'))
  UNION ALL SELECT 1 FROM donation_requests WHERE @id IN (requester_id,donor_id) AND status IN ('pending','selected')
  UNION ALL SELECT 1 FROM offers WHERE @id IN (buyer_id,seller_id)
    AND ((status IN ('pending','countered') AND expires_at>@now)
      OR (status='accepted' AND consumed_by_order_id IS NULL AND consumed_at IS NULL
          AND (accepted_checkout_expires_at IS NULL OR accepted_checkout_expires_at>@now)))
  UNION ALL SELECT 1 FROM inventory_reservations r JOIN listings l ON l.id=r.listing_id
    WHERE @id IN (r.holder_user_id,l.seller_id) AND r.status='active' AND (r.expires_at IS NULL OR r.expires_at>@now)
  UNION ALL SELECT 1 FROM review_challenges WHERE challenger_id=@id AND status='open'
  LIMIT 1`;

export function deleteAccount(sqlite: Database.Database, id: string, now: string) {
  return sqlite.transaction(() => {
    const eligible = sqlite.prepare(`SELECT phone_e164 FROM users WHERE id=? AND role='user'
      AND (phone_verified=1 OR EXISTS (SELECT 1 FROM google_accounts WHERE user_id=users.id))
      AND is_flagged=0 AND merchant_application_status!='pending'`).pluck().get(id);
    if (!eligible) return false;
    expireStaleHolds(sqlite, now);
    if (sqlite.prepare(pending).get({ id, now })) return false;
    // Unconfirmed requests have no hold or fee. Close them so they cannot be confirmed after deletion.
    sqlite.prepare(`UPDATE inspection_requests SET status='expired', updated_at=?
      WHERE status='requested' AND ? IN (requester_id,seller_id)`).run(now, id);
    for (const table of ['sessions', 'pilot_invitations', 'favorites', 'saved_searches', 'notification_preferences', 'push_subscriptions', 'cart_items']) {
      sqlite.prepare('DELETE FROM ' + table + ' WHERE user_id=?').run(id);
    }
    sqlite.prepare('DELETE FROM delivery_details WHERE checkout_session_id IN (SELECT id FROM checkout_sessions WHERE buyer_id=?)').run(id);
    sqlite.prepare('DELETE FROM notification_events WHERE recipient_user_id=?').run(id);
    sqlite.prepare('DELETE FROM listing_photos WHERE uploader_id=? AND listing_id IS NULL').run(id);
    const variants = palestinePhoneVariants(String(eligible));
    const phoneTargets = variants.length > 0 ? variants : [String(eligible)];
    const ph = phoneTargets.map(() => '?').join(', ');
    sqlite.prepare(`DELETE FROM otp_challenges WHERE phone_e164 IN (${ph})`).run(...phoneTargets);
    sqlite.prepare(`UPDATE phone_confirmation_audit SET phone_e164='deleted-' || ? WHERE phone_e164 IN (${ph})`).run(id, ...phoneTargets);
    sqlite.prepare("UPDATE listings SET moderation_status='archived', expires_at=? WHERE seller_id=?").run(now, id);
    sqlite.prepare('DELETE FROM google_accounts WHERE user_id=?').run(id);
    sqlite.prepare(`UPDATE users SET phone_e164='deleted-' || id, phone_verified=0, is_adult_confirmed=0,
      alias_name='حساب محذوف', real_name=NULL, area='', shop_name=NULL, merchant_proof_note=NULL,
      is_approved_merchant=0, merchant_application_status='none', payout_method='cash_shop',
      bank_transfer_fee_agorot=0 WHERE id=?`).run(id);
    return true;
  }).immediate();
}
