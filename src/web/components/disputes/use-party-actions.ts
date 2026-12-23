import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { DisputeRemedy } from '@domain/disputes/rules';
import type { DisputeActionContext } from '@web/components/disputes/dispute-action-context';
import { parseDisputeRefundAmountInput } from '@web/lib/dispute-refund-amount';
import { acceptDisputeAgreement, postDisputeResponse, submitDisputeAppeal } from '@web/lib/disputes-api';

/** The reply form a buyer, seller or staff member uses, optionally as a settlement proposal. */
export function useResponseDraft({ disputeId, feedback, refresh }: DisputeActionContext) {
  const [responseBody, setResponseBody] = useState<string>('');
  const [proposeAgreement, setProposeAgreement] = useState<boolean>(false);
  const [proposedRemedy, setProposedRemedy] = useState<DisputeRemedy>('partial_refund');
  const [proposedAmountShekels, setProposedAmountShekels] = useState<string>('');

  const mutation = useMutation({
    mutationFn: (proposedAmountAgorot: number | undefined) =>
      postDisputeResponse(disputeId!, {
        kind: proposeAgreement ? 'agreement_proposal' : 'response',
        bodyAr: responseBody.trim(),
        ...(proposeAgreement ? { proposedRemedy, proposedAmountAgorot } : {}),
      }),
    onSuccess: () => {
      feedback.succeed('تم تسجيل ردك في ملف القضية الخاص.');
      setResponseBody('');
      setProposeAgreement(false);
      setProposedAmountShekels('');
      refresh();
    },
    onError: (err: Error) => feedback.fail(err.message),
  });

  const submit = () => {
    if (!proposeAgreement) {
      feedback.clearError();
      mutation.mutate(undefined);
      return;
    }
    const parsed = parseDisputeRefundAmountInput(proposedRemedy, proposedAmountShekels);
    if (!parsed.ok) {
      feedback.fail(parsed.error);
      return;
    }
    feedback.clearError();
    mutation.mutate(parsed.amountAgorot);
  };

  const reset = () => {
    setResponseBody('');
    setProposeAgreement(false);
    setProposedRemedy('partial_refund');
    setProposedAmountShekels('');
  };

  return {
    responseBody, setResponseBody, proposeAgreement, setProposeAgreement, proposedRemedy, setProposedRemedy,
    proposedAmountShekels, setProposedAmountShekels, mutation, submit, reset,
  };
}

/** The one-time appeal a buyer or seller can file after the first decision. */
export function useAppealDraft({ disputeId, feedback, refresh }: DisputeActionContext) {
  const [appealReason, setAppealReason] = useState<string>('');
  const mutation = useMutation({
    mutationFn: () => submitDisputeAppeal(disputeId!, { reasonAr: appealReason.trim() }),
    onSuccess: () => {
      feedback.succeed('تم تقديم الاستئناف وأُحيلت القضية للمراجعة النهائية.');
      setAppealReason('');
      refresh();
    },
    onError: (err: Error) => feedback.fail(err.message),
  });
  return { appealReason, setAppealReason, mutation, reset: () => setAppealReason('') };
}

/** Accepting the other side's settlement proposal. */
export function useAcceptAgreement({ disputeId, feedback, refresh }: DisputeActionContext) {
  return useMutation({
    mutationFn: (responseId?: string) => acceptDisputeAgreement(disputeId!, undefined, responseId),
    onSuccess: (res) => {
      feedback.succeed(
        res.refundProcessingStatus === 'pending_cash_refund'
          ? 'تم توثيق الاتفاق الودي، وتبقى التسوية معلّقة لحين صرف الاسترداد المالي.'
          : 'تم توثيق الاتفاق الودي وفك تعليق التسوية.',
      );
      refresh();
    },
    onError: (err: Error) => feedback.fail(err.message),
  });
}

export type ResponseDraft = ReturnType<typeof useResponseDraft>;
export type AppealDraft = ReturnType<typeof useAppealDraft>;
