import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type {
  BuyerReliabilityEventType,
  BuyerReliabilityFaultSource,
  DisputeRemedy,
} from '@domain/disputes/rules';
import type { DisputeActionContext } from '@web/components/disputes/dispute-action-context';
import { parseDisputeRefundAmountInput } from '@web/lib/dispute-refund-amount';
import {
  decideDisputeAsStaff,
  recordBuyerReliabilityAsStaff,
  resolveAppealAsStaff,
  type DisputeDetailResponse,
} from '@web/lib/disputes-api';

/** Staff deciding an open case: the remedy, an optional refund amount and the reasons. */
export function useStaffDecision({ disputeId, feedback, refresh }: DisputeActionContext) {
  const [decidedRemedy, setDecidedRemedy] = useState<DisputeRemedy>('full_refund');
  const [decidedRefundShekels, setDecidedRefundShekels] = useState<string>('');
  const [decisionSummary, setDecisionSummary] = useState<string>('');
  const [overrideWindow, setOverrideWindow] = useState<boolean>(false);

  const mutation = useMutation({
    mutationFn: (decidedRefundAgorot: number | undefined) =>
      decideDisputeAsStaff(disputeId!, {
        decidedRemedy,
        decidedRefundAgorot,
        decisionSummaryAr: decisionSummary.trim(),
        overrideResponseWindow: overrideWindow,
      }),
    onSuccess: (res) => {
      feedback.succeed(
        res.holdKeptForRefund
          ? 'تم تسجيل قرار الاسترداد، وبقي تعليق التسوية نشطاً لحين صرف المبلغ للمشتري.'
          : 'تم تسجيل قرار الإدارة وفك تعليق التسوية عن الطلب.',
      );
      setDecisionSummary('');
      setDecidedRefundShekels('');
      setOverrideWindow(false);
      refresh();
    },
    onError: (err: Error) => feedback.fail(err.message),
  });

  const submit = () => {
    const parsed = parseDisputeRefundAmountInput(decidedRemedy, decidedRefundShekels);
    if (!parsed.ok) return feedback.fail(parsed.error);
    feedback.clearError();
    mutation.mutate(parsed.amountAgorot);
  };

  const reset = () => {
    setDecidedRemedy('full_refund');
    setDecidedRefundShekels('');
    setDecisionSummary('');
    setOverrideWindow(false);
  };

  return {
    decidedRemedy, setDecidedRemedy,
    decidedRefundShekels, setDecidedRefundShekels,
    decisionSummary, setDecisionSummary,
    overrideWindow, setOverrideWindow,
    mutation, submit, reset,
  };
}

export type AppealOutcome = 'upheld' | 'overturned' | 'modified';

/** Staff giving the final ruling on an appealed case. */
export function useAppealResolution({ disputeId, feedback, refresh }: DisputeActionContext) {
  const [appealOutcome, setAppealOutcome] = useState<AppealOutcome>('upheld');
  const [appealFinalRemedy, setAppealFinalRemedy] = useState<DisputeRemedy>('dismissed');
  const [appealRefundShekels, setAppealRefundShekels] = useState<string>('');
  const [appealDecisionText, setAppealDecisionText] = useState<string>('');

  const mutation = useMutation({
    mutationFn: (decidedRefundAgorot: number | undefined) =>
      resolveAppealAsStaff(disputeId!, {
        outcome: appealOutcome,
        decidedRemedy: appealFinalRemedy,
        decidedRefundAgorot,
        appealDecisionAr: appealDecisionText.trim(),
      }),
    onSuccess: () => {
      feedback.succeed('تم تسجيل قرار الاستئناف النهائي وإغلاق القضية.');
      setAppealDecisionText('');
      setAppealRefundShekels('');
      refresh();
    },
    onError: (err: Error) => feedback.fail(err.message),
  });

  const submit = () => {
    const parsed = parseDisputeRefundAmountInput(appealFinalRemedy, appealRefundShekels);
    if (!parsed.ok) return feedback.fail(parsed.error);
    feedback.clearError();
    mutation.mutate(parsed.amountAgorot);
  };

  const reset = () => {
    setAppealOutcome('upheld');
    setAppealFinalRemedy('dismissed');
    setAppealRefundShekels('');
    setAppealDecisionText('');
  };

  return {
    appealOutcome, setAppealOutcome,
    appealFinalRemedy, setAppealFinalRemedy,
    appealRefundShekels, setAppealRefundShekels,
    appealDecisionText, setAppealDecisionText,
    mutation, submit, reset,
  };
}

/** Which side is at fault by default for each kind of buyer reliability event. */
function defaultFaultSource(eventType: BuyerReliabilityEventType): BuyerReliabilityFaultSource {
  if (eventType === 'justified_refusal') return 'seller_misdescription';
  return eventType === 'emergency_exception' ? 'external' : 'buyer';
}

/** Staff adding an event to the buyer's private reliability record. */
export function useReliabilityNote(
  { feedback, refresh }: DisputeActionContext,
  detail: DisputeDetailResponse | undefined,
) {
  const [eventType, setEventTypeState] = useState<BuyerReliabilityEventType>('justified_refusal');
  const [faultSource, setFaultSource] = useState<BuyerReliabilityFaultSource>('seller_misdescription');
  const [notes, setNotes] = useState<string>('');

  const mutation = useMutation({
    mutationFn: () =>
      recordBuyerReliabilityAsStaff({
        buyerId: detail!.dispute.buyerId,
        orderId: detail!.dispute.orderId,
        disputeId: detail!.dispute.id,
        eventType,
        faultSource,
        notesAr: notes.trim(),
      }),
    onSuccess: (res) => {
      feedback.succeed(
        res.countsAgainstReliability
          ? 'تم توثيق الواقعة في سجل الموثوقية الخاص للمشتري.'
          : 'تم توثيق الرفض المبرّر دون أي تأثير سلبي على موثوقية المشتري.',
      );
      setNotes('');
      refresh();
    },
    onError: (err: Error) => feedback.fail(err.message),
  });

  const setEventType = (next: BuyerReliabilityEventType) => {
    setEventTypeState(next);
    setFaultSource(defaultFaultSource(next));
  };

  const reset = () => {
    setEventType('justified_refusal');
    setNotes('');
  };

  return { eventType, setEventType, notes, setNotes, mutation, reset };
}

export type StaffDecision = ReturnType<typeof useStaffDecision>;
export type AppealResolution = ReturnType<typeof useAppealResolution>;
export type ReliabilityNote = ReturnType<typeof useReliabilityNote>;
