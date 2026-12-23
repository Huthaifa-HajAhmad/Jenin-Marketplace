import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { DisputeReason, DisputeRemedy } from '@domain/disputes/rules';
import { openDispute } from '@web/lib/disputes-api';
import type { ActionFeedback } from '@web/lib/use-action-feedback';

/** The "open a private complaint" form: its fields and the request that files the complaint. */
export function useComplaintIntake(feedback: ActionFeedback, refresh: (nextSelectedId?: string) => void) {
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [reason, setReason] = useState<DisputeReason>('undisclosed_defect');
  const [requestedRemedy, setRequestedRemedy] = useState<DisputeRemedy>('full_refund');
  const [detailsAr, setDetailsAr] = useState<string>('');
  const [evidenceNote, setEvidenceNote] = useState<string>('');

  const openMutation = useMutation({
    mutationFn: () =>
      openDispute({
        orderId: selectedOrderId,
        reason,
        requestedRemedy,
        detailsAr: detailsAr.trim(),
        evidence: evidenceNote.trim()
          ? [{ kind: 'text_note', labelAr: 'ملاحظة ودليل مرفق', value: evidenceNote.trim() }]
          : [],
      }),
    onSuccess: (res) => {
      feedback.succeed(
        res.holdPlaced
          ? 'تم تسجيل الشكوى الخاصة وتجميد مستحقات الطلب من التسوية الأسبوعية، وبدأت مهلة 48 ساعة لرد الطرف الآخر.'
          : 'تم تسجيل الشكوى الخاصة وبدأت مهلة 48 ساعة لرد الطرف الآخر.',
      );
      setSelectedOrderId('');
      setDetailsAr('');
      setEvidenceNote('');
      refresh(res.dispute.id);
    },
    onError: (err: Error) => feedback.fail(err.message),
  });

  return {
    selectedOrderId, setSelectedOrderId,
    reason, setReason,
    requestedRemedy, setRequestedRemedy,
    detailsAr, setDetailsAr,
    evidenceNote, setEvidenceNote,
    openMutation,
    canSubmit: Boolean(selectedOrderId && detailsAr.trim().length >= 8),
  };
}

export type ComplaintIntake = ReturnType<typeof useComplaintIntake>;
