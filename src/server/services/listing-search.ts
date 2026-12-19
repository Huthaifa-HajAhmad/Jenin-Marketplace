import type Database from 'better-sqlite3';
import { computeAvailableStock } from '../../domain/inventory/rules';
import {
  toPublicSellerSummary,
  type ConditionGrade,
  type DefectCode,
  type FulfillmentOption,
  type MeasurementKey,
  type ModerationStatus,
  type PublicSellerSummary,
} from '../../domain/listings/rules';
import type { ListingType, SellerChannel, ServiceMode } from '../../domain/pricing/fees';
import { expandSearchGroups } from '../../shared/arabic/normalize';

export interface PublicListingPhoto {
  id: string;
  displayUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
}

export interface PublicListingVariant {
  id: string;
  sizeLabel: string;
  colorAr: string;
  physicalStock: number;
  activeReservedQty: number;
  availableStock: number;
  variantPriceAgorot: number | null;
  isInspectionReserved: boolean;
  isInspected: boolean;
}

export interface PublicListingDto {
  id: string;
  sellerChannel: SellerChannel;
  listingType: ListingType;
  serviceMode: ServiceMode;
  category: string;
  titleAr: string;
  descriptionAr: string;
  brand: string | null;
  colorAr: string;
  sizeLabel: string;
  sizeType: string;
  condition: ConditionGrade;
  isSealed: boolean;
  noKnownDefects: boolean;
  defects: DefectCode[];
  defectDetails: string | null;
  measurements: Partial<Record<MeasurementKey, number>>;
  priceAgorot: number;
  regularPriceAgorot: number | null;
  discountPct: number | null;
  isNegotiable: boolean;
  fulfillmentOptions: FulfillmentOption[];
  area: string;
  moderationStatus: ModerationStatus;
  isInspected: boolean;
  hasCatalogPhoto: boolean;
  expiresAt: string;
  createdAt: string;
  photos: PublicListingPhoto[];
  variants: PublicListingVariant[];
  seller: PublicSellerSummary;
}

export interface SearchListingsParams {
  q?: string;
  category?: string;
  sellerChannel?: 'all' | SellerChannel;
  listingType?: 'all' | ListingType;
  condition?: string;
  area?: string;
  minPriceAgorot?: number;
  maxPriceAgorot?: number;
  inspectedOnly?: boolean;
  negotiableOnly?: boolean;
  minDiscountPct?: number;
  limit?: number;
  offset?: number;
}

interface JoinedListingRow {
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

interface PhotoRow {
  id: string;
  listing_id: string;
  display_key: string;
  thumb_key: string;
  width: number;
  height: number;
}

interface VariantRow {
  id: string;
  listing_id: string;
  size_label: string;
  color_ar: string;
  physical_stock: number;
  variant_price_agorot: number | null;
  is_inspected: number;
  active_reserved_qty: number;
  inspection_reserved_count: number;
}

function escapeFtsTerm(term: string): string {
  return term.replace(/"/g, '""');
}

export function buildFtsMatchQuery(rawQuery: string): string | null {
  const groups = expandSearchGroups(rawQuery);
  if (groups.length === 0) return null;

  const groupExprs = groups.map((variants) => {
    const terms = variants.map((variant) => {
      const tokens = variant.split(' ').filter(Boolean);
      if (tokens.length > 1) {
        return `"${escapeFtsTerm(tokens.join(' '))}"*`;
      }
      return `"${escapeFtsTerm(variant)}"*`;
    });
    return terms.length === 1 ? terms[0]! : `(${terms.join(' OR ')})`;
  });

  return groupExprs.join(' AND ');
}

/**
 * Interleaves listings so no single merchant shop holds more than 2 consecutive slots.
 */
function preventShopDominance(items: PublicListingDto[]): PublicListingDto[] {
  const remaining = [...items];
  const ordered: PublicListingDto[] = [];

  while (remaining.length > 0) {
    const prev1 = ordered[ordered.length - 1];
    const prev2 = ordered[ordered.length - 2];
    const blockedMerchantId =
      prev1 &&
      prev2 &&
      prev1.sellerChannel === 'merchant' &&
      prev2.sellerChannel === 'merchant' &&
      prev1.seller.id === prev2.seller.id
        ? prev1.seller.id
        : null;

    let pickIndex = 0;
    if (blockedMerchantId) {
      const altIndex = remaining.findIndex(
        (item) => !(item.sellerChannel === 'merchant' && item.seller.id === blockedMerchantId),
      );
      if (altIndex !== -1) {
        pickIndex = altIndex;
      }
    }

    const [picked] = remaining.splice(pickIndex, 1);
    if (picked) ordered.push(picked);
  }

  return ordered;
}

function mapRowsToDtos(
  sqlite: Database.Database,
  rows: JoinedListingRow[],
  nowIso: string,
): PublicListingDto[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');
  const photoRows = sqlite
    .prepare(
      `SELECT id, listing_id, display_key, thumb_key, width, height
       FROM listing_photos
       WHERE listing_id IN (${placeholders})
       ORDER BY sort_order ASC, created_at ASC`,
    )
    .all(...ids) as PhotoRow[];

  const variantRows = sqlite
    .prepare(
      `SELECT
        v.id,
        v.listing_id,
        v.size_label,
        v.color_ar,
        v.physical_stock,
        v.variant_price_agorot,
        v.is_inspected,
        COALESCE((
          SELECT SUM(r.qty)
          FROM inventory_reservations r
          WHERE r.variant_id = v.id AND r.status = 'active' AND (r.expires_at IS NULL OR r.expires_at > ?)
        ), 0) AS active_reserved_qty,
        COALESCE((
          SELECT COUNT(*)
          FROM inventory_reservations r
          WHERE r.variant_id = v.id AND r.kind = 'inspection_hold' AND r.status = 'active'
            AND (r.expires_at IS NULL OR r.expires_at > ?)
        ), 0) AS inspection_reserved_count
       FROM listing_variants v
       WHERE v.listing_id IN (${placeholders})
       ORDER BY v.created_at ASC`,
    )
    .all(nowIso, nowIso, ...ids) as VariantRow[];

  const photosByListing = new Map<string, PublicListingPhoto[]>();
  for (const p of photoRows) {
    const list = photosByListing.get(p.listing_id) ?? [];
    list.push({
      id: p.id,
      displayUrl: `/uploads/${p.display_key}`,
      thumbUrl: `/uploads/${p.thumb_key}`,
      width: p.width,
      height: p.height,
    });
    photosByListing.set(p.listing_id, list);
  }

  const variantsByListing = new Map<string, PublicListingVariant[]>();
  for (const v of variantRows) {
    const list = variantsByListing.get(v.listing_id) ?? [];
    list.push({
      id: v.id,
      sizeLabel: v.size_label,
      colorAr: v.color_ar,
      physicalStock: v.physical_stock,
      activeReservedQty: v.active_reserved_qty,
      availableStock: computeAvailableStock(v.physical_stock, v.active_reserved_qty),
      variantPriceAgorot: v.variant_price_agorot,
      isInspectionReserved: v.inspection_reserved_count > 0,
      isInspected: Boolean(v.is_inspected),
    });
    variantsByListing.set(v.listing_id, list);
  }

  return rows.map((r) => ({
    id: r.id,
    sellerChannel: r.seller_channel,
    listingType: r.listing_type,
    serviceMode: r.service_mode,
    category: r.category,
    titleAr: r.title_ar,
    descriptionAr: r.description_ar,
    brand: r.brand,
    colorAr: r.color_ar,
    sizeLabel: r.size_label,
    sizeType: r.size_type,
    condition: r.condition,
    isSealed: Boolean(r.is_sealed),
    noKnownDefects: Boolean(r.no_known_defects),
    defects: JSON.parse(r.defects_json) as DefectCode[],
    defectDetails: r.defect_details,
    measurements: JSON.parse(r.measurements_json) as Partial<Record<MeasurementKey, number>>,
    priceAgorot: r.price_agorot,
    regularPriceAgorot: r.regular_price_agorot,
    discountPct: r.discount_pct,
    isNegotiable: Boolean(r.is_negotiable),
    fulfillmentOptions: JSON.parse(r.fulfillment_options_json) as FulfillmentOption[],
    area: r.area,
    moderationStatus: r.moderation_status,
    isInspected: Boolean(r.is_inspected),
    hasCatalogPhoto: Boolean(r.has_catalog_photo),
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    photos: photosByListing.get(r.id) ?? [],
    variants: variantsByListing.get(r.id) ?? [],
    seller: toPublicSellerSummary(
      {
        id: r.seller_id,
        aliasName: r.alias_name,
        shopName: r.shop_name,
        area: r.seller_area,
        isApprovedMerchant: Boolean(r.is_approved_merchant),
        completedSalesCount: r.completed_sales_count,
        activeListingsCount: r.active_listings_count,
      },
      r.seller_channel,
    ),
  }));
}

export function searchPublicListings(
  sqlite: Database.Database,
  params: SearchListingsParams,
  now = new Date(),
): { items: PublicListingDto[]; total: number } {
  const nowIso = now.toISOString();
  const conditions: string[] = [
    "l.moderation_status = 'active'",
    `(l.listing_type = 'sale' OR NOT EXISTS (
      SELECT 1 FROM donation_requests d
      WHERE d.listing_id = l.id AND d.status IN ('selected', 'completed')
    ))`,
    'l.expires_at > ?',
  ];
  const args: unknown[] = [nowIso];

  const variantFilters: string[] = [
    `(lv.physical_stock - COALESCE((
      SELECT SUM(r.qty)
      FROM inventory_reservations r
      WHERE r.variant_id = lv.id AND r.status = 'active' AND (r.expires_at IS NULL OR r.expires_at > ?)
    ), 0)) > 0`,
  ];
  args.push(nowIso);

  if (params.minPriceAgorot !== undefined) {
    variantFilters.push('COALESCE(lv.variant_price_agorot, l.price_agorot) >= ?');
    args.push(params.minPriceAgorot);
  }
  if (params.maxPriceAgorot !== undefined) {
    variantFilters.push('COALESCE(lv.variant_price_agorot, l.price_agorot) <= ?');
    args.push(params.maxPriceAgorot);
  }

  conditions.push(
    `EXISTS (SELECT 1 FROM listing_variants lv WHERE lv.listing_id = l.id AND ${variantFilters.join(' AND ')})`,
  );

  const ftsQuery = params.q ? buildFtsMatchQuery(params.q) : null;
  let ftsJoin = '';
  if (ftsQuery) {
    ftsJoin = 'INNER JOIN listings_fts fts ON fts.listing_id = l.id';
    conditions.push('listings_fts MATCH ?');
    args.push(ftsQuery);
  }

  if (params.category && params.category !== 'all') {
    conditions.push('l.category = ?');
    args.push(params.category);
  }
  if (params.sellerChannel && params.sellerChannel !== 'all') {
    conditions.push('l.seller_channel = ?');
    args.push(params.sellerChannel);
  }
  if (params.listingType && params.listingType !== 'all') {
    conditions.push('l.listing_type = ?');
    args.push(params.listingType);
  }
  if (params.condition && params.condition !== 'all') {
    conditions.push('l.condition = ?');
    args.push(params.condition);
  }
  if (params.area && params.area.trim()) {
    conditions.push('l.area = ?');
    args.push(params.area.trim());
  }
  if (params.inspectedOnly) {
    conditions.push('l.is_inspected = 1');
  }
  if (params.negotiableOnly) {
    conditions.push('l.is_negotiable = 1');
  }
  if (params.minDiscountPct !== undefined && params.minDiscountPct > 0) {
    conditions.push('l.discount_pct >= ?');
    args.push(params.minDiscountPct);
  }

  const sql = `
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
    FROM listings l
    INNER JOIN users u ON u.id = l.seller_id
    ${ftsJoin}
    WHERE ${conditions.join(' AND ')}
    ORDER BY l.created_at DESC
  `;

  const rows = sqlite.prepare(sql).all(nowIso, ...args) as JoinedListingRow[];
  const dtos = preventShopDominance(mapRowsToDtos(sqlite, rows, nowIso));

  const offset = Math.max(0, params.offset ?? 0);
  const limit = Math.min(100, Math.max(1, params.limit ?? 40));
  return {
    items: dtos.slice(offset, offset + limit),
    total: dtos.length,
  };
}

export function getPublicListingById(
  sqlite: Database.Database,
  listingId: string,
  viewer?: { userId: string; role: string } | null,
  now = new Date(),
): PublicListingDto | null {
  const nowIso = now.toISOString();
  const row = sqlite
    .prepare(
      `SELECT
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
      FROM listings l
      INNER JOIN users u ON u.id = l.seller_id
      WHERE l.id = ?`,
    )
    .get(nowIso, listingId) as JoinedListingRow | undefined;

  if (!row || (row.listing_type === 'donation' && !viewer)) return null;

  const isStaff = viewer?.role === 'staff' || viewer?.role === 'admin';
  const isOwner = viewer?.userId === row.seller_id;
  if (row.listing_type === 'donation' && !isStaff && !isOwner) {
    const reservation = sqlite.prepare(`
      SELECT requester_id FROM donation_requests
      WHERE listing_id = ? AND status IN ('selected', 'completed')
    `).get(row.id) as { requester_id: string } | undefined;
    if (reservation && reservation.requester_id !== viewer?.userId) return null;
  }
  if ((row.moderation_status !== 'active' || row.expires_at <= nowIso) && !isStaff && !isOwner) {
    return null;
  }

  return mapRowsToDtos(sqlite, [row], nowIso)[0] ?? null;
}
