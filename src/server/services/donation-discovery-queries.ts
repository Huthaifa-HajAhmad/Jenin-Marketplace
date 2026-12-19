import type {
  DonationFulfillmentMethod,
  DonationRequestStatus,
} from '../../domain/donations/rules';
import type {
  ConditionGrade,
  DefectCode,
  FulfillmentOption,
  MeasurementKey,
} from '../../domain/listings/rules';
import { normalizeArabicSearch } from '../../shared/arabic/normalize';
import {
  loadDonationPhotosByListingIds,
  parseJsonSafe,
  type AdminDonationSummaryDto,
  type DonationPhotoDto,
  type DonationServiceDeps,
  type PublicDonationDiscoveryItem,
} from './donation-types';

interface ListingRow {
  id: string;
  seller_id: string;
  category: string;
  title_ar: string;
  description_ar: string;
  brand: string | null;
  color_ar: string;
  size_label: string;
  size_type: string;
  condition: ConditionGrade;
  no_known_defects: number;
  defects_json: string;
  defect_details: string | null;
  measurements_json: string;
  fulfillment_options_json: string;
  area: string;
  moderation_status: string;
  normalized_text: string;
  expires_at: string;
  created_at: string;
  donor_alias: string;
}

interface MyReqRow {
  id: string;
  listing_id?: string;
  status: DonationRequestStatus;
  fulfillment_method: DonationFulfillmentMethod;
  delivery_fee_agorot: number;
  created_at: string;
}

function toDiscoveryItem(
  row: ListingRow,
  viewerUserId: string,
  photos: DonationPhotoDto[],
  myReq: MyReqRow | null,
  deliveryFeeAgorot: number,
): PublicDonationDiscoveryItem {
  return {
    id: row.id,
    category: row.category,
    titleAr: row.title_ar,
    descriptionAr: row.description_ar,
    brand: row.brand,
    colorAr: row.color_ar,
    sizeLabel: row.size_label,
    sizeType: row.size_type,
    condition: row.condition,
    noKnownDefects: Boolean(row.no_known_defects),
    defects: parseJsonSafe<DefectCode[]>(row.defects_json, []),
    defectDetails: row.defect_details,
    measurements: parseJsonSafe<Partial<Record<MeasurementKey, number>>>(row.measurements_json, {}),
    fulfillmentOptions: parseJsonSafe<FulfillmentOption[]>(row.fulfillment_options_json, [
      'shop_pickup',
    ]),
    area: row.area,
    itemPriceAgorot: 0,
    platformCommissionAgorot: 0,
    quotedDeliveryFeeAgorot: deliveryFeeAgorot,
    donorAlias: row.donor_alias,
    isOwnListing: row.seller_id === viewerUserId,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    photos,
    myRequest: myReq
      ? {
          id: myReq.id,
          status: myReq.status,
          fulfillmentMethod: myReq.fulfillment_method,
          deliveryFeeAgorot: myReq.delivery_fee_agorot,
          createdAt: myReq.created_at,
        }
      : null,
  };
}

export function listAvailableDonationListings(
  deps: DonationServiceDeps,
  viewerUserId: string,
  filters: { q?: string; category?: string; area?: string; size?: string } = {},
): PublicDonationDiscoveryItem[] {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const deliveryFee = deps.defaultParcelDeliveryFeeAgorot ?? 2000;

  const conditions: string[] = [
    `l.listing_type = 'donation'`,
    `l.moderation_status = 'active'`,
    `l.expires_at > ?`,
    `NOT EXISTS (
      SELECT 1 FROM donation_requests dr
      WHERE dr.listing_id = l.id AND dr.status IN ('selected', 'completed')
    )`,
  ];
  const params: unknown[] = [nowIso];

  if (filters.category?.trim()) {
    conditions.push(`l.category = ?`);
    params.push(filters.category.trim());
  }
  if (filters.area?.trim()) {
    conditions.push(`l.area = ?`);
    params.push(filters.area.trim());
  }
  if (filters.size?.trim()) {
    conditions.push(`LOWER(l.size_label) = LOWER(?)`);
    params.push(filters.size.trim());
  }

  let rows = deps.sqlite
    .prepare(
      `SELECT l.*, u.alias_name AS donor_alias
       FROM listings l
       JOIN users u ON u.id = l.seller_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY l.created_at DESC
       LIMIT 100`,
    )
    .all(...params) as ListingRow[];

  if (filters.q?.trim()) {
    const normalizedQuery = normalizeArabicSearch(filters.q);
    if (normalizedQuery) {
      const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
      rows = rows.filter((r) => {
        const hay = normalizeArabicSearch(`${r.title_ar} ${r.description_ar} ${r.normalized_text}`);
        return tokens.every((tok) => hay.includes(tok));
      });
    }
  }

  const listingIds = rows.map((r) => r.id);
  const photoMap = loadDonationPhotosByListingIds(deps.sqlite, listingIds);
  const myReqMap = new Map<string, MyReqRow>();

  if (listingIds.length > 0) {
    const placeholders = listingIds.map(() => '?').join(', ');
    const myRows = deps.sqlite
      .prepare(
        `SELECT id, listing_id, status, fulfillment_method, delivery_fee_agorot, created_at
         FROM donation_requests
         WHERE requester_id = ? AND listing_id IN (${placeholders})
         ORDER BY created_at DESC`,
      )
      .all(viewerUserId, ...listingIds) as Array<MyReqRow & { listing_id: string }>;

    for (const mr of myRows) {
      if (!myReqMap.has(mr.listing_id)) {
        myReqMap.set(mr.listing_id, mr);
      }
    }
  }

  return rows.map((r) =>
    toDiscoveryItem(
      r,
      viewerUserId,
      photoMap.get(r.id) ?? [],
      myReqMap.get(r.id) ?? null,
      deliveryFee,
    ),
  );
}

export function getPrivateDonationListingDetail(
  deps: DonationServiceDeps,
  viewerUserId: string,
  listingId: string,
): PublicDonationDiscoveryItem | null {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const deliveryFee = deps.defaultParcelDeliveryFeeAgorot ?? 2000;

  const row = deps.sqlite
    .prepare(
      `SELECT l.*, u.alias_name AS donor_alias
       FROM listings l
       JOIN users u ON u.id = l.seller_id
       WHERE l.id = ? AND l.listing_type = 'donation'`,
    )
    .get(listingId) as ListingRow | undefined;

  if (!row) return null;

  const reservedRow = deps.sqlite
    .prepare(
      `SELECT id FROM donation_requests
       WHERE listing_id = ? AND status IN ('selected', 'completed')
       LIMIT 1`,
    )
    .get(listingId) as { id: string } | undefined;

  const myReq = deps.sqlite
    .prepare(
      `SELECT id, status, fulfillment_method, delivery_fee_agorot, created_at
       FROM donation_requests
       WHERE listing_id = ? AND requester_id = ?
       ORDER BY created_at DESC
       LIMIT 1`,
    )
    .get(listingId, viewerUserId) as MyReqRow | undefined;

  const isDonor = row.seller_id === viewerUserId;
  const isAvailable =
    row.moderation_status === 'active' && row.expires_at > nowIso && !reservedRow;

  const isRecipient = myReq?.status === 'selected' || myReq?.status === 'completed';
  if (!isAvailable && !isDonor && !isRecipient) {
    return null;
  }

  const photoMap = loadDonationPhotosByListingIds(deps.sqlite, [row.id]);
  return toDiscoveryItem(row, viewerUserId, photoMap.get(row.id) ?? [], myReq ?? null, deliveryFee);
}

export function getAdminDonationSummary(deps: DonationServiceDeps): AdminDonationSummaryDto {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const activeRow = deps.sqlite
    .prepare(
      `SELECT COUNT(*) AS cnt FROM listings l
       WHERE l.listing_type = 'donation' AND l.moderation_status = 'active' AND l.expires_at > ?
         AND NOT EXISTS (
           SELECT 1 FROM donation_requests dr
           WHERE dr.listing_id = l.id AND dr.status IN ('selected', 'completed')
         )`,
    )
    .get(nowIso) as { cnt: number };

  const reservedRow = deps.sqlite
    .prepare(`SELECT COUNT(*) AS cnt FROM donation_requests WHERE status = 'selected'`)
    .get() as { cnt: number };

  const completedRow = deps.sqlite
    .prepare(
      `SELECT
         COUNT(*) AS completed_cnt,
         COUNT(DISTINCT donor_id) AS donors_cnt,
         SUM(CASE WHEN fulfillment_method = 'shop_pickup' THEN 1 ELSE 0 END) AS pickup_cnt,
         SUM(CASE WHEN fulfillment_method = 'recipient_paid_delivery' THEN 1 ELSE 0 END) AS delivery_cnt
       FROM donation_requests
       WHERE status = 'completed'`,
    )
    .get() as {
    completed_cnt: number;
    donors_cnt: number;
    pickup_cnt: number | null;
    delivery_cnt: number | null;
  };

  return {
    activeDonationListings: activeRow.cnt,
    reservedDonationListings: reservedRow.cnt,
    completedDonations: completedRow.completed_cnt,
    participatingDonorsCount: completedRow.donors_cnt,
    freePickupCompletedCount: completedRow.pickup_cnt ?? 0,
    recipientPaidDeliveryCompletedCount: completedRow.delivery_cnt ?? 0,
  };
}
