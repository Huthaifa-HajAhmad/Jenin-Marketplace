import type Database from 'better-sqlite3';
import type { SellerChannel } from '../../domain/pricing/fees';

/**
 * How many listings of this seller staff really accepted, by approving them or by receiving the item
 * at the shop. A listing that the seller only published and withdrew says nothing about trust.
 */
export function countApprovedListings(sqlite: Database.Database, sellerId: string) {
  const count = sqlite.prepare<[string, SellerChannel], number>(`
    SELECT COUNT(*) FROM listings l
    WHERE l.seller_id = ? AND l.seller_channel = ?
      AND l.moderation_status != 'rejected' AND l.archive_reason IS NOT 'admin_report'
      AND (l.managed_intake_at IS NOT NULL
        OR EXISTS (SELECT 1 FROM moderation_logs m WHERE m.listing_id = l.id AND m.decision = 'approve'))
  `).pluck();
  return {
    approvedPersonalListingsCount: count.get(sellerId, 'personal')!,
    approvedMerchantListingsCount: count.get(sellerId, 'merchant')!,
  };
}
