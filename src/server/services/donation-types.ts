import type Database from 'better-sqlite3';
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
import { inspectChatMessage } from '../../domain/messaging/contact-filter';

export interface DonationServiceDeps {
  sqlite: Database.Database;
  now?: () => Date;
  defaultParcelDeliveryFeeAgorot?: number;
}

export type DonationActionResult<T> =
  | ({ ok: true } & T)
  | {
      ok: false;
      status: 400 | 403 | 404 | 409;
      error: string;
      code?: string;
      matchedCategory?: string;
    };

export class DonationRollback extends Error {
  constructor(
    public readonly status: 400 | 403 | 404 | 409,
    public readonly errorMsg: string,
    public readonly code?: string,
    public readonly matchedCategory?: string,
  ) {
    super(errorMsg);
  }
}

export interface DonationRequestRow {
  id: string;
  listing_id: string;
  donor_id: string;
  requester_id: string;
  status: DonationRequestStatus;
  fulfillment_method: DonationFulfillmentMethod;
  delivery_fee_agorot: number;
  delivery_area: string | null;
  delivery_landmark?: string | null;
  delivery_phone?: string | null;
  note_ar: string | null;
  donor_note_ar: string | null;
  handover_note_ar: string | null;
  reserved_at: string | null;
  completed_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DonationPhotoDto {
  id: string;
  displayUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
}

export interface PublicDonationDiscoveryItem {
  id: string;
  category: string;
  titleAr: string;
  descriptionAr: string;
  brand: string | null;
  colorAr: string;
  sizeLabel: string;
  sizeType: string;
  condition: ConditionGrade;
  noKnownDefects: boolean;
  defects: DefectCode[];
  defectDetails: string | null;
  measurements: Partial<Record<MeasurementKey, number>>;
  fulfillmentOptions: FulfillmentOption[];
  area: string;
  itemPriceAgorot: 0;
  platformCommissionAgorot: 0;
  quotedDeliveryFeeAgorot: number;
  donorAlias: string;
  isOwnListing: boolean;
  expiresAt: string;
  createdAt: string;
  photos: DonationPhotoDto[];
  myRequest: {
    id: string;
    status: DonationRequestStatus;
    fulfillmentMethod: DonationFulfillmentMethod;
    deliveryFeeAgorot: number;
    createdAt: string;
  } | null;
}

export interface DonorIncomingRequestDto {
  id: string;
  listingId: string;
  requesterAlias: string;
  requesterArea: string;
  status: DonationRequestStatus;
  fulfillmentMethod: DonationFulfillmentMethod;
  deliveryFeeAgorot: number;
  deliveryArea: string | null;
  noteAr: string | null;
  donorNoteAr: string | null;
  handoverNoteAr: string | null;
  reservedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface DonorOwnListingDto {
  id: string;
  category: string;
  titleAr: string;
  sizeLabel: string;
  colorAr: string;
  condition: ConditionGrade;
  area: string;
  moderationStatus: string;
  fulfillmentOptions: FulfillmentOption[];
  expiresAt: string;
  createdAt: string;
  thumbUrl: string | null;
  reservationState: 'pending_review' | 'open' | 'reserved' | 'completed' | 'closed';
  requests: DonorIncomingRequestDto[];
}

export interface RequesterOwnRequestDto {
  id: string;
  listingId: string;
  listingTitleAr: string;
  listingCategory: string;
  listingSizeLabel: string;
  listingColorAr: string;
  listingArea: string;
  listingThumbUrl: string | null;
  donorAlias: string;
  status: DonationRequestStatus;
  fulfillmentMethod: DonationFulfillmentMethod;
  itemPriceAgorot: 0;
  platformCommissionAgorot: 0;
  deliveryFeeAgorot: number;
  deliveryArea: string | null;
  deliveryLandmark?: string | null;
  deliveryPhone?: string | null;
  noteAr: string | null;
  donorNoteAr: string | null;
  handoverNoteAr: string | null;
  reservedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface AdminDonationSummaryDto {
  activeDonationListings: number;
  reservedDonationListings: number;
  completedDonations: number;
  participatingDonorsCount: number;
  freePickupCompletedCount: number;
  recipientPaidDeliveryCompletedCount: number;
}

export function parseJsonSafe<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function checkDonationContactFilter(text: string | undefined): void {
  if (!text || !text.trim()) return;
  const check = inspectChatMessage(text);
  if (!check.allowed) {
    throw new DonationRollback(
      400,
      check.warningAr ?? 'لا يسمح بمشاركة وسائل تواصل خارجية داخل الملاحظات الخاصة.',
      'CONTACT_SHARING_BLOCKED',
      check.matchedCategory,
    );
  }
}

export function runDonationImmediate<T>(
  sqlite: Database.Database,
  fn: () => T,
): DonationActionResult<T> {
  const tx = sqlite.transaction(fn);
  try {
    return { ok: true, ...tx.immediate() };
  } catch (err) {
    if (err instanceof DonationRollback) {
      return {
        ok: false,
        status: err.status,
        error: err.errorMsg,
        code: err.code,
        matchedCategory: err.matchedCategory,
      };
    }
    if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) {
      return {
        ok: false,
        status: 409,
        error: 'يوجد طلب نشط أو حجز قائم لهذا التبرع بالفعل.',
      };
    }
    throw err;
  }
}

export function loadDonationPhotosByListingIds(
  sqlite: Database.Database,
  listingIds: string[],
): Map<string, DonationPhotoDto[]> {
  const map = new Map<string, DonationPhotoDto[]>();
  if (listingIds.length === 0) return map;

  const placeholders = listingIds.map(() => '?').join(', ');
  const rows = sqlite
    .prepare(
      `SELECT id, listing_id, display_key, thumb_key, width, height
       FROM listing_photos
       WHERE listing_id IN (${placeholders})
       ORDER BY sort_order ASC, created_at ASC`,
    )
    .all(...listingIds) as Array<{
    id: string;
    listing_id: string;
    display_key: string;
    thumb_key: string;
    width: number;
    height: number;
  }>;

  for (const r of rows) {
    const arr = map.get(r.listing_id) ?? [];
    arr.push({
      id: r.id,
      displayUrl: `/uploads/${r.display_key}`,
      thumbUrl: `/uploads/${r.thumb_key}`,
      width: r.width,
      height: r.height,
    });
    map.set(r.listing_id, arr);
  }
  return map;
}
