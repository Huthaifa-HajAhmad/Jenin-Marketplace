import type Database from 'better-sqlite3';
import type { ConditionGrade, ModerationStatus } from '../../domain/listings/rules';
import type { ListingType, SellerChannel, ServiceMode } from '../../domain/pricing/fees';

export interface JoinedListingRow {
  id: string;
  seller_id: string;
  seller_channel: SellerChannel;
  listing_type: ListingType;
  service_mode: ServiceMode;
  category: string;
  title_ar: string;
  description_ar: string;
  brand: string | null;
  color_ar: string;
  size_label: string;
  size_type: string;
  condition: ConditionGrade;
  is_sealed: number;
  no_known_defects: number;
  defects_json: string;
  defect_details: string | null;
  measurements_json: string;
  price_agorot: number;
  regular_price_agorot: number | null;
  discount_pct: number | null;
  is_negotiable: number;
  fulfillment_options_json: string;
  area: string;
  moderation_status: ModerationStatus;
  is_inspected: number;
  has_catalog_photo: number;
  expires_at: string;
  created_at: string;
  alias_name: string;
  shop_name: string | null;
  seller_area: string;
  is_approved_merchant: number;
  completed_sales_count: number;
  active_listings_count: number;
}

export function listingRows(sqlite: Database.Database, ids: string[], nowIso: string) {
  if (!ids.length) return [];
  return sqlite.prepare<[string, string], JoinedListingRow>(`
    SELECT
      l.*,
      u.alias_name,
      u.shop_name,
      u.area AS seller_area,
      u.is_approved_merchant,
      u.completed_sales_count,
      (
        SELECT COUNT(*)
        FROM listings l2
        WHERE l2.seller_id = u.id AND l2.moderation_status = 'active' AND l2.expires_at > ? AND l2.listing_type = 'sale'
      ) AS active_listings_count
    FROM json_each(?) page
    JOIN listings l ON l.id = page.value
    JOIN users u ON u.id = l.seller_id
    ORDER BY page.key
  `).all(nowIso, JSON.stringify(ids));
}
