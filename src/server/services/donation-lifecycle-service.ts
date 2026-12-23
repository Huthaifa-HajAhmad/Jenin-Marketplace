import { canTransitionDonationRequest } from '../../domain/donations/rules';
import {
  checkDonationContactFilter,
  DonationRollback,
  runDonationImmediate,
  type DonationActionResult,
  type DonationRequestRow,
  type DonationServiceDeps,
} from './donation-types';

export function declineDonationRequest(
  deps: DonationServiceDeps,
  donorId: string,
  requestId: string,
): DonationActionResult<{ requestId: string; status: 'declined' }> {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  return runDonationImmediate(deps.sqlite, () => {
    const reqRow = deps.sqlite
      .prepare(`SELECT * FROM donation_requests WHERE id = ?`)
      .get(requestId) as DonationRequestRow | undefined;

    if (!reqRow) throw new DonationRollback(404, 'طلب التبرع غير موجود.');
    if (reqRow.donor_id !== donorId) {
      throw new DonationRollback(403, 'صلاحية الاعتذار عن الطلب مخصصة لصاحب التبرع فقط.');
    }
    if (!canTransitionDonationRequest(reqRow.status, 'declined')) {
      throw new DonationRollback(409, 'لا يمكن رفض هذا الطلب في حالته الحالية.');
    }

    deps.sqlite
      .prepare(`UPDATE donation_requests SET status = 'declined', updated_at = ? WHERE id = ?`)
      .run(nowIso, reqRow.id);

    return { requestId: reqRow.id, status: 'declined' as const };
  });
}

export function releaseDonationReservation(
  deps: DonationServiceDeps,
  donorId: string,
  requestId: string,
): DonationActionResult<{ requestId: string; status: 'released' }> {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  return runDonationImmediate(deps.sqlite, () => {
    const reqRow = deps.sqlite
      .prepare(`SELECT * FROM donation_requests WHERE id = ?`)
      .get(requestId) as DonationRequestRow | undefined;

    if (!reqRow) throw new DonationRollback(404, 'طلب التبرع غير موجود.');
    if (reqRow.donor_id !== donorId) {
      throw new DonationRollback(403, 'صلاحية فك الحجز مخصصة لصاحب التبرع فقط.');
    }
    if (!canTransitionDonationRequest(reqRow.status, 'released')) {
      throw new DonationRollback(409, 'يمكن فك الحجز فقط للطلبات المحجوزة حالياً.');
    }

    deps.sqlite
      .prepare(`UPDATE donation_requests SET status = 'released', updated_at = ? WHERE id = ?`)
      .run(nowIso, reqRow.id);

    return { requestId: reqRow.id, status: 'released' as const };
  });
}

export function cancelDonationRequest(
  deps: DonationServiceDeps,
  requesterId: string,
  requestId: string,
): DonationActionResult<{ requestId: string; status: 'cancelled' }> {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  return runDonationImmediate(deps.sqlite, () => {
    const reqRow = deps.sqlite
      .prepare(`SELECT * FROM donation_requests WHERE id = ?`)
      .get(requestId) as DonationRequestRow | undefined;

    if (!reqRow) throw new DonationRollback(404, 'طلب التبرع غير موجود.');
    if (reqRow.requester_id !== requesterId) {
      throw new DonationRollback(403, 'يمكنك إلغاء طلباتك الخاصة فقط.');
    }
    if (!canTransitionDonationRequest(reqRow.status, 'cancelled')) {
      throw new DonationRollback(409, 'لا يمكن إلغاء هذا الطلب في حالته الحالية.');
    }

    deps.sqlite
      .prepare(`UPDATE donation_requests SET status = 'cancelled', updated_at = ? WHERE id = ?`)
      .run(nowIso, reqRow.id);

    return { requestId: reqRow.id, status: 'cancelled' as const };
  });
}

export function completeDonationHandover(
  deps: DonationServiceDeps,
  actorUserId: string,
  actorRole: 'user' | 'staff' | 'admin',
  requestId: string,
  input: { handoverNoteAr?: string } = {},
): DonationActionResult<{
  request: {
    id: string;
    listingId: string;
    status: 'completed';
    completedAt: string;
    closedAt: string;
    handoverNoteAr: string | null;
  };
}> {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  return runDonationImmediate(deps.sqlite, () => {
    checkDonationContactFilter(input.handoverNoteAr);

    const reqRow = deps.sqlite
      .prepare(`SELECT * FROM donation_requests WHERE id = ?`)
      .get(requestId) as DonationRequestRow | undefined;

    if (!reqRow) throw new DonationRollback(404, 'طلب التبرع غير موجود.');

    const isStaff = actorRole === 'staff' || actorRole === 'admin';
    if (reqRow.donor_id !== actorUserId && !isStaff) {
      throw new DonationRollback(403, 'تأكيد التسليم وإغلاق التبرع مخصص للمتبرع أو فريق الإدارة.');
    }
    if (!canTransitionDonationRequest(reqRow.status, 'completed')) {
      throw new DonationRollback(409, 'يمكن تأكيد التسليم فقط بعد حجز القطعة لمستلم محدد.');
    }

    const cleanNote = input.handoverNoteAr?.trim() ? input.handoverNoteAr.trim() : null;

    deps.sqlite
      .prepare(
        `UPDATE donation_requests
         SET status = 'completed', handover_note_ar = ?, completed_at = ?, closed_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(cleanNote, nowIso, nowIso, nowIso, reqRow.id);

    deps.sqlite
      .prepare(
        `UPDATE listings
         SET moderation_status = 'archived', archive_reason = 'seller_manual', updated_at = ?
         WHERE id = ?`,
      )
      .run(nowIso, reqRow.listing_id);

    deps.sqlite
      .prepare(`UPDATE listing_variants SET physical_stock = 0 WHERE listing_id = ?`)
      .run(reqRow.listing_id);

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
        status: 'completed' as const,
        completedAt: nowIso,
        closedAt: nowIso,
        handoverNoteAr: cleanNote,
      },
    };
  });
}
