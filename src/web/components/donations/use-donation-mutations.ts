import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { DonationFulfillmentMethod } from '@domain/donations/rules';
import {
  cancelDonationRequestApi,
  completeDonationHandoverApi,
  createDonationRequestApi,
  declineDonationRequestApi,
  releaseDonationReservationApi,
  selectDonationRecipientApi,
} from '@web/lib/donation-api';
import { useActionFeedback } from '@web/lib/use-action-feedback';

export interface DonationRequestPayload {
  fulfillmentMethod: DonationFulfillmentMethod;
  deliveryArea?: string;
  deliveryLandmark?: string;
  deliveryPhone?: string;
  expectedDeliveryFeeAgorot?: number;
  noteAr?: string;
}

/** The success handler shared by every donation action: show the message and reload donation data. */
function useDonationRefresh() {
  const qc = useQueryClient();
  const feedback = useActionFeedback();
  const done = (successMsg: string) => {
    feedback.succeed(successMsg);
    void qc.invalidateQueries({ queryKey: ['donations-listings'] });
    void qc.invalidateQueries({ queryKey: ['donations-listing-detail'] });
    void qc.invalidateQueries({ queryKey: ['donations-mine'] });
    void qc.invalidateQueries({ queryKey: ['nav-counts'] });
  };
  return {
    feedback,
    done,
    onError: (err: Error) => {
      feedback.fail(err.message);
      void qc.invalidateQueries({ queryKey: ['donations-listings'] });
      void qc.invalidateQueries({ queryKey: ['donations-listing-detail'] });
    },
  };
}

/** Every donation action: request an item, and the donor's and requester's follow-up steps. */
export function useDonationMutations() {
  const { feedback, done, onError } = useDonationRefresh();
  const createRequest = useMutation({
    mutationFn: (vars: { listingId: string; payload: DonationRequestPayload }) =>
      createDonationRequestApi(vars.listingId, vars.payload),
    onSuccess: () => done('تم إرسال طلب التبرع الخاص بنجاح بسرية تامة.'),
    onError,
  });
  const selectRecipient = useMutation({
    mutationFn: (vars: { requestId: string; donorNoteAr?: string }) =>
      selectDonationRecipientApi(vars.requestId, vars.donorNoteAr),
    onSuccess: () => done('تم اختيار المستلم وحجز القطعة سرياً بنجاح.'),
    onError,
  });
  const decline = useMutation({
    mutationFn: (requestId: string) => declineDonationRequestApi(requestId),
    onSuccess: () => done('تم تحديث حالة الطلب بسرية.'),
    onError,
  });
  const release = useMutation({
    mutationFn: (requestId: string) => releaseDonationReservationApi(requestId),
    onSuccess: () => done('تم فك الحجز وإعادة القطعة للتصفح المتاح.'),
    onError,
  });
  const cancel = useMutation({
    mutationFn: (requestId: string) => cancelDonationRequestApi(requestId),
    onSuccess: () => done('تم إلغاء طلبك بنجاح.'),
    onError,
  });
  const complete = useMutation({
    mutationFn: (vars: { requestId: string; handoverNoteAr?: string }) =>
      completeDonationHandoverApi(vars.requestId, vars.handoverNoteAr),
    onSuccess: () => done('تم تأكيد التسليم وإغلاق إعلان التبرع بنجاح.'),
    onError,
  });
  const all = [createRequest, selectRecipient, decline, release, cancel, complete];
  return {
    feedback, createRequest, selectRecipient, decline, release, cancel, complete,
    isMutating: all.some((mutation) => mutation.isPending),
  };
}

export type DonationMutations = ReturnType<typeof useDonationMutations>;
