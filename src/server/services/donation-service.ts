import crypto from 'node:crypto';
import { parsePalestinePhone } from '../../shared/arabic/normalize';
import {
  canTransitionDonationRequest,
  computeDonationFeeBreakdown,
  isDonationListingAvailable,
  validateDonationFulfillmentChoice,
  type DonationFulfillmentMethod,
  type DonationRequestStatus,
} from '../../domain/donations/rules';
import type { FulfillmentOption, ModerationStatus } from '../../domain/listings/rules';
import type { ListingType } from '../../domain/pricing/fees';
import {
  checkDonationContactFilter,
  DonationRollback,
  parseJsonSafe,
  runDonationImmediate,
  type DonationActionResult,
  type DonationRequestRow,
  type DonationServiceDeps,
} from './donation-types';

export {
  cancelDonationRequest,
  completeDonationHandover,
  declineDonationRequest,
  releaseDonationReservation,
} from './donation-lifecycle-service';
export type { DonationActionResult, DonationServiceDeps } from './donation-types';

export function createDonationRequest(
  deps: DonationServiceDeps,
  requesterId: string,
  listingId: string,
  input: {
    fulfillmentMethod: DonationFulfillmentMethod;
    deliveryArea?: string;
    deliveryLandmark?: string;
    deliveryPhone?: string;
    expectedDeliveryFeeAgorot?: number;
    noteAr?: string;
  },
): DonationActionResult<{
  request: {
    id: string;
    listingId: string;
    status: DonationRequestStatus;
    fulfillmentMethod: DonationFulfillmentMethod;
    itemPriceAgorot: 0;
    platformCommissionAgorot: 0;
    deliveryFeeAgorot: number;
    deliveryArea: string | null;
    noteAr: string | null;
    createdAt: string;
  };
}> {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const defaultDeliveryFee = deps.defaultParcelDeliveryFeeAgorot ?? 2000;

  return runDonationImmediate(deps.sqlite, () => {
    checkDonationContactFilter(input.noteAr);

    const listing = deps.sqlite
      .prepare(
        `SELECT id, seller_id, listing_type, moderation_status, expires_at, fulfillment_options_json
         FROM listings WHERE id = ?`,
      )
      .get(listingId) as
      | {
          id: string;
          seller_id: string;
          listing_type: ListingType;
          moderation_status: ModerationStatus;
          expires_at: string;
          fulfillment_options_json: string;
        }
      | undefined;

    if (!listing) {
      throw new DonationRollback(404, 'إعلان التبرع غير موجود.');
    }
    if (listing.seller_id === requesterId) {
      throw new DonationRollback(400, 'لا يمكنك طلب قطعة قمت بنشرها للتبرع بنفسك.');
    }

    const reserved = deps.sqlite
      .prepare(
        `SELECT id FROM donation_requests
         WHERE listing_id = ? AND status IN ('selected', 'completed')
         LIMIT 1`,
      )
      .get(listingId) as { id: string } | undefined;

    const availability = isDonationListingAvailable(
      {
        listingType: listing.listing_type,
        moderationStatus: listing.moderation_status,
        expiresAt: listing.expires_at,
      },
      Boolean(reserved),
      now,
    );
    if (!availability.ok) {
      throw new DonationRollback(availability.status, availability.error);
    }

    const fulfillmentOptions = parseJsonSafe<FulfillmentOption[]>(
      listing.fulfillment_options_json,
      ['shop_pickup'],
    );
    const fulfillmentCheck = validateDonationFulfillmentChoice(
      input.fulfillmentMethod,
      fulfillmentOptions,
    );
    if (!fulfillmentCheck.ok) {
      throw new DonationRollback(400, fulfillmentCheck.error);
    }

    const existingActive = deps.sqlite
      .prepare(
        `SELECT id FROM donation_requests
         WHERE listing_id = ? AND requester_id = ? AND status IN ('pending', 'selected')
         LIMIT 1`,
      )
      .get(listingId, requesterId) as { id: string } | undefined;

    if (existingActive) {
      throw new DonationRollback(409, 'لديك طلب خاص قائم بالفعل لهذه القطعة.');
    }

    const fees = computeDonationFeeBreakdown(input.fulfillmentMethod, defaultDeliveryFee);
    if (
      input.expectedDeliveryFeeAgorot !== undefined &&
      fees.deliveryFeeAgorot !== input.expectedDeliveryFeeAgorot
    ) {
      throw new DonationRollback(409, 'تغيّرت أجرة التوصيل المحدّدة. راجع الأجرة الجديدة ثم أعد إرسال الطلب.');
    }
    const deliveryArea =
      input.fulfillmentMethod === 'recipient_paid_delivery'
        ? input.deliveryArea?.trim() || 'جنين'
        : null;
    let deliveryLandmark: string | null = null;
    let deliveryPhone: string | null = null;
    if (input.fulfillmentMethod === 'recipient_paid_delivery') {
      deliveryLandmark = input.deliveryLandmark?.trim() || '';
      if (deliveryLandmark.length < 4) {
        throw new DonationRollback(400, 'أدخل العنوان أو أقرب معلم للتوصيل (4 أحرف على الأقل).');
      }
      const parsedPhone = parsePalestinePhone(input.deliveryPhone ?? '');
      if (!parsedPhone) {
        throw new DonationRollback(400, 'أدخل رقم هاتف فلسطينياً صالحاً للتواصل عند التوصيل.');
      }
      deliveryPhone = parsedPhone.e164;
    }
    const cleanNote = input.noteAr?.trim() ? input.noteAr.trim() : null;
    const id = `dreq_${crypto.randomUUID()}`;

    deps.sqlite
      .prepare(
        `INSERT INTO donation_requests (
           id, listing_id, donor_id, requester_id, status, fulfillment_method,
           delivery_fee_agorot, delivery_area, delivery_landmark, delivery_phone, note_ar, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        listing.id,
        listing.seller_id,
        requesterId,
        input.fulfillmentMethod,
        fees.deliveryFeeAgorot,
        deliveryArea,
        deliveryLandmark,
        deliveryPhone,
        cleanNote,
        nowIso,
        nowIso,
      );

    return {
      request: {
        id,
        listingId: listing.id,
        status: 'pending' as DonationRequestStatus,
        fulfillmentMethod: input.fulfillmentMethod,
        itemPriceAgorot: 0 as const,
        platformCommissionAgorot: 0 as const,
        deliveryFeeAgorot: fees.deliveryFeeAgorot,
        deliveryArea,
        noteAr: cleanNote,
        createdAt: nowIso,
      },
    };
  });
}

export function selectDonationRecipient(
  deps: DonationServiceDeps,
  donorId: string,
  requestId: string,
  input: { donorNoteAr?: string } = {},
): DonationActionResult<{
  request: {
    id: string;
    listingId: string;
    status: 'selected';
    reservedAt: string;
    donorNoteAr: string | null;
  };
}> {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();

  return runDonationImmediate(deps.sqlite, () => {
    checkDonationContactFilter(input.donorNoteAr);

    const reqRow = deps.sqlite
      .prepare(`SELECT * FROM donation_requests WHERE id = ?`)
      .get(requestId) as DonationRequestRow | undefined;

    if (!reqRow) {
      throw new DonationRollback(404, 'طلب التبرع غير موجود.');
    }
    if (reqRow.donor_id !== donorId) {
      throw new DonationRollback(403, 'صلاحية اختيار المستلم مخصصة لصاحب التبرع فقط.');
    }
    if (!canTransitionDonationRequest(reqRow.status, 'selected')) {
      throw new DonationRollback(409, 'لا يمكن اختيار هذا الطلب في حالته الحالية.');
    }

    const listing = deps.sqlite
      .prepare(`SELECT listing_type, moderation_status, expires_at FROM listings WHERE id = ?`)
      .get(reqRow.listing_id) as
      | { listing_type: ListingType; moderation_status: ModerationStatus; expires_at: string }
      | undefined;

    if (!listing) {
      throw new DonationRollback(404, 'إعلان التبرع غير موجود.');
    }

    const existingReserved = deps.sqlite
      .prepare(
        `SELECT id FROM donation_requests
         WHERE listing_id = ? AND status IN ('selected', 'completed')
         LIMIT 1`,
      )
      .get(reqRow.listing_id) as { id: string } | undefined;

    const availability = isDonationListingAvailable(
      {
        listingType: listing.listing_type,
        moderationStatus: listing.moderation_status,
        expiresAt: listing.expires_at,
      },
      Boolean(existingReserved),
      now,
    );
    if (!availability.ok) {
      throw new DonationRollback(availability.status, availability.error);
    }

    const requester = deps.sqlite
      .prepare(
        `SELECT u.phone_verified, u.is_adult_confirmed,
                ((u.role = 'user' OR u.phone_verified = 1) AND EXISTS(SELECT 1 FROM google_accounts g WHERE g.user_id = u.id)) AS google_linked
         FROM users u WHERE u.id = ?`,
      )
      .get(reqRow.requester_id) as
      | { phone_verified: number; is_adult_confirmed: number; google_linked: number }
      | undefined;

    if (!requester || !(requester.phone_verified || requester.google_linked) || !requester.is_adult_confirmed) {
      throw new DonationRollback(409, 'يجب أن يكون حساب المستلم موثقاً لإتمام الحجز.');
    }

    const cleanNote = input.donorNoteAr?.trim() ? input.donorNoteAr.trim() : null;

    deps.sqlite
      .prepare(
        `UPDATE donation_requests
         SET status = 'selected', donor_note_ar = ?, reserved_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(cleanNote, nowIso, nowIso, reqRow.id);

    deps.sqlite
      .prepare(
        `UPDATE donation_requests
         SET status = 'declined', updated_at = ?
         WHERE listing_id = ? AND id != ? AND status = 'pending'`,
      )
      .run(nowIso, reqRow.listing_id, reqRow.id);

    return {
      request: {
        id: reqRow.id,
        listingId: reqRow.listing_id,
        status: 'selected' as const,
        reservedAt: nowIso,
        donorNoteAr: cleanNote,
      },
    };
  });
}
