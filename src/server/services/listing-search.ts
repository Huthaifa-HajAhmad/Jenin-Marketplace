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
import { catalogPage, type SearchListingsParams } from './catalog-page';
import { listingRows, type JoinedListingRow } from './listing-rows';

export { buildFtsMatchQuery, type SearchListingsParams } from './catalog-page';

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
  return sqlite.transaction(() => {
    const { ids, total } = catalogPage(sqlite, params, nowIso);
    const rows = listingRows(sqlite, ids, nowIso);
    return { items: mapRowsToDtos(sqlite, rows, nowIso), total };
  })();
}

export function getPublicListingById(
  sqlite: Database.Database,
  listingId: string,
  viewer?: { userId: string; role: string } | null,
  now = new Date(),
): PublicListingDto | null {
  const nowIso = now.toISOString();
  const [row] = listingRows(sqlite, [listingId], nowIso);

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
