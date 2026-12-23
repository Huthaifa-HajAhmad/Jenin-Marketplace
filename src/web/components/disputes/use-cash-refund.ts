import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { isRefundRemedy } from '@domain/disputes/rules';
import { checkCashRefund, executeDisputeRefund } from '@web/components/disputes/dispute-refund';
import type { DisputeActionContext } from '@web/components/disputes/dispute-action-context';
import type { DisputeCaseDto, DisputeDetailResponse } from '@web/lib/disputes-api';

/** Staff paying out a refund the case already decided, in cash at the shop. */
export function useCashRefund(
  { feedback, refresh }: DisputeActionContext,
  detail: DisputeDetailResponse | undefined,
) {
  const [cashRefundConfirmShekels, setCashRefundConfirmShekels] = useState<string>('');
  const [cashRefundConfirmed, setCashRefundConfirmed] = useState<boolean>(false);

  const mutation = useMutation({
    mutationFn: (params: { dispute: DisputeCaseDto; confirmedAgorot: number; receiptRef?: string }) =>
      executeDisputeRefund(params.dispute, detail?.order ?? null, params.confirmedAgorot, params.receiptRef),
    onSuccess: (res) => {
      feedback.succeed(`تم تنفيذ الاسترداد وفك تعليق التسوية بنجاح (مرجع الإيصال: ${res.receiptRef}).`);
      setCashRefundConfirmShekels('');
      setCashRefundConfirmed(false);
      refresh();
    },
    onError: (err: Error) => feedback.fail(err.message),
  });

  const submit = () => {
    const dispute = detail?.dispute;
    if (!dispute || !dispute.decidedRemedy || !isRefundRemedy(dispute.decidedRemedy)) return;
    const checked = checkCashRefund(dispute, cashRefundConfirmed, cashRefundConfirmShekels);
    if (!checked.ok) {
      feedback.fail(checked.error);
      return;
    }
    feedback.clearError();
    mutation.mutate({ dispute, confirmedAgorot: checked.agorot });
  };

  const reset = () => {
    setCashRefundConfirmShekels('');
    setCashRefundConfirmed(false);
  };

  return {
    cashRefundConfirmShekels, setCashRefundConfirmShekels,
    cashRefundConfirmed, setCashRefundConfirmed,
    mutation, submit, reset,
  };
}

export type CashRefund = ReturnType<typeof useCashRefund>;
