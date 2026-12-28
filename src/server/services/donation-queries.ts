import type {
  DonationFulfillmentMethod,
  DonationRequestStatus,
} from '../../domain/donations/rules';
import type { ConditionGrade, FulfillmentOption } from '../../domain/listings/rules';
import { archiveExpiredListings } from './inventory-service';
import {
  loadDonationPhotosByListingIds,
  parseJsonSafe,
  type DonationServiceDeps,
  type DonorIncomingRequestDto,
  type DonorOwnListingDto,
  type RequesterOwnRequestDto,
} from './donation-types';

export {
  getAdminDonationSummary,
  getPrivateDonationListingDetail,
  listAvailableDonationListings,
} from './donation-discovery-queries';
export type {
  AdminDonationSummaryDto,
  DonationPhotoDto,
  DonorIncomingRequestDto,
  DonorOwnListingDto,
  PublicDonationDiscoveryItem,
  RequesterOwnRequestDto,
} from './donation-types';

export function listMyDonationActivity(
  deps: DonationServiceDeps,
  userId: string,
): { myDonationListings: DonorOwnListingDto[]; myRequests: RequesterOwnRequestDto[] } {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  archiveExpiredListings(deps.sqlite, nowIso);

  const ownListings = deps.sqlite
    .prepare(
      `SELECT id, category, title_ar, size_label, color_ar, condition, area,
              moderation_status, fulfillment_options_json, expires_at, created_at
       FROM listings
       WHERE seller_id = ? AND listing_type = 'donation'
       ORDER BY created_at DESC`,
    )
    .all(userId) as Array<{
    id: string;
    category: string;
    title_ar: string;
    size_label: string;
    color_ar: string;
    condition: ConditionGrade;
    area: string;
    moderation_status: string;
    fulfillment_options_json: string;
    expires_at: string;
    created_at: string;
  }>;

  const ownListingIds = ownListings.map((l) => l.id);
  const ownPhotoMap = loadDonationPhotosByListingIds(deps.sqlite, ownListingIds);

  const incomingByListing = new Map<string, DonorIncomingRequestDto[]>();
  if (ownListingIds.length > 0) {
    const placeholders = ownListingIds.map(() => '?').join(', ');
    const incomingRows = deps.sqlite
      .prepare(
        `SELECT dr.id, dr.listing_id, u.alias_name AS requester_alias, u.area AS requester_area,
                dr.status, dr.fulfillment_method, dr.delivery_fee_agorot, dr.delivery_area,
                dr.note_ar, dr.donor_note_ar, dr.handover_note_ar,
                dr.reserved_at, dr.completed_at, dr.created_at
         FROM donation_requests dr
         JOIN users u ON u.id = dr.requester_id
         WHERE dr.listing_id IN (${placeholders}) AND dr.donor_id = ?
         ORDER BY dr.created_at DESC`,
      )
      .all(...ownListingIds, userId) as Array<{
      id: string;
      listing_id: string;
      requester_alias: string;
      requester_area: string;
      status: DonationRequestStatus;
      fulfillment_method: DonationFulfillmentMethod;
      delivery_fee_agorot: number;
      delivery_area: string | null;
      note_ar: string | null;
      donor_note_ar: string | null;
      handover_note_ar: string | null;
      reserved_at: string | null;
      completed_at: string | null;
      created_at: string;
    }>;

    for (const r of incomingRows) {
      const arr = incomingByListing.get(r.listing_id) ?? [];
      arr.push({
        id: r.id,
        listingId: r.listing_id,
        requesterAlias: r.requester_alias,
        requesterArea: r.requester_area,
        status: r.status,
        fulfillmentMethod: r.fulfillment_method,
        deliveryFeeAgorot: r.delivery_fee_agorot,
        deliveryArea: r.delivery_area,
        noteAr: r.note_ar,
        donorNoteAr: r.donor_note_ar,
        handoverNoteAr: r.handover_note_ar,
        reservedAt: r.reserved_at,
        completedAt: r.completed_at,
        createdAt: r.created_at,
      });
      incomingByListing.set(r.listing_id, arr);
    }
  }

  const myDonationListings: DonorOwnListingDto[] = ownListings.map((l) => {
    const reqs = incomingByListing.get(l.id) ?? [];
    const hasCompleted = reqs.some((r) => r.status === 'completed');
    const hasSelected = reqs.some((r) => r.status === 'selected');
    const reservationState = hasCompleted
      ? 'completed'
      : hasSelected
        ? 'reserved'
        : l.moderation_status === 'pending_review'
          ? 'pending_review'
          : l.moderation_status === 'active' && l.expires_at > nowIso
            ? 'open'
            : 'closed';

    return {
      id: l.id,
      category: l.category,
      titleAr: l.title_ar,
      sizeLabel: l.size_label,
      colorAr: l.color_ar,
      condition: l.condition,
      area: l.area,
      moderationStatus: l.moderation_status,
      fulfillmentOptions: parseJsonSafe<FulfillmentOption[]>(l.fulfillment_options_json, [
        'shop_pickup',
      ]),
      expiresAt: l.expires_at,
      createdAt: l.created_at,
      thumbUrl: ownPhotoMap.get(l.id)?.[0]?.thumbUrl ?? null,
      reservationState,
      requests: reqs,
    };
  });

  const reqRows = deps.sqlite
    .prepare(
      `SELECT dr.id, dr.listing_id, dr.status, dr.fulfillment_method, dr.delivery_fee_agorot,
              dr.delivery_area, dr.delivery_landmark, dr.delivery_phone,
              dr.note_ar, dr.donor_note_ar, dr.handover_note_ar,
              dr.reserved_at, dr.completed_at, dr.created_at,
              l.title_ar AS listing_title_ar, l.category AS listing_category,
              l.size_label AS listing_size_label, l.color_ar AS listing_color_ar,
              l.area AS listing_area, u.alias_name AS donor_alias
       FROM donation_requests dr
       JOIN listings l ON l.id = dr.listing_id
       JOIN users u ON u.id = dr.donor_id
       WHERE dr.requester_id = ?
       ORDER BY dr.created_at DESC`,
    )
    .all(userId) as Array<{
    id: string;
    listing_id: string;
    status: DonationRequestStatus;
    fulfillment_method: DonationFulfillmentMethod;
    delivery_fee_agorot: number;
    delivery_area: string | null;
    delivery_landmark: string | null;
    delivery_phone: string | null;
    note_ar: string | null;
    donor_note_ar: string | null;
    handover_note_ar: string | null;
    reserved_at: string | null;
    completed_at: string | null;
    created_at: string;
    listing_title_ar: string;
    listing_category: string;
    listing_size_label: string;
    listing_color_ar: string;
    listing_area: string;
    donor_alias: string;
  }>;

  const reqPhotoMap = loadDonationPhotosByListingIds(
    deps.sqlite,
    [...new Set(reqRows.map((r) => r.listing_id))],
  );

  const myRequests: RequesterOwnRequestDto[] = reqRows.map((r) => ({
    id: r.id,
    listingId: r.listing_id,
    listingTitleAr: r.listing_title_ar,
    listingCategory: r.listing_category,
    listingSizeLabel: r.listing_size_label,
    listingColorAr: r.listing_color_ar,
    listingArea: r.listing_area,
    listingThumbUrl: reqPhotoMap.get(r.listing_id)?.[0]?.thumbUrl ?? null,
    donorAlias: r.donor_alias,
    status: r.status,
    fulfillmentMethod: r.fulfillment_method,
    itemPriceAgorot: 0,
    platformCommissionAgorot: 0,
    deliveryFeeAgorot: r.delivery_fee_agorot,
    deliveryArea: r.delivery_area,
    deliveryLandmark: r.delivery_landmark,
    deliveryPhone: r.delivery_phone,
    noteAr: r.note_ar,
    donorNoteAr: r.status === 'selected' || r.status === 'completed' ? r.donor_note_ar : null,
    handoverNoteAr: r.status === 'completed' ? r.handover_note_ar : null,
    reservedAt: r.reserved_at,
    completedAt: r.completed_at,
    createdAt: r.created_at,
  }));

  return { myDonationListings, myRequests };
}
