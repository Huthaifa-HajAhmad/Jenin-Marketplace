import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useCashRefund } from '@web/components/disputes/use-cash-refund';
import { useComplaintIntake } from '@web/components/disputes/use-complaint-intake';
import type { DisputeActionContext } from '@web/components/disputes/dispute-action-context';
import { useOrderIdParam, type DisputeViewTab } from '@web/components/disputes/use-order-id-param';
import { useAcceptAgreement, useAppealDraft, useResponseDraft } from '@web/components/disputes/use-party-actions';
import { useAppealResolution, useReliabilityNote, useStaffDecision } from '@web/components/disputes/use-staff-actions';
import {
  fetchAccessibleDisputeOrders,
  fetchAdminDisputes,
  fetchDisputeDetail,
  fetchMyDisputes,
  type DisputeDetailResponse,
} from '@web/lib/disputes-api';
import { invalidateAfterDisputeMutation, queryKeys } from '@web/lib/query-keys';
import { useAccount } from '@web/lib/use-account';
import { useActionFeedback } from '@web/lib/use-action-feedback';

/** The signed-in user's orders that can take a complaint, plus their cases and (for staff) every case. */
function useDisputeLists(userId: string | null, statusFilter: string, verified: boolean, isStaff: boolean, linkedOrderId: string | null) {
  const orders = useQuery({
    queryKey: queryKeys.disputeAccessibleOrders(userId, linkedOrderId),
    queryFn: () => fetchAccessibleDisputeOrders(linkedOrderId),
    enabled: verified,
  });
  const mine = useQuery({
    queryKey: queryKeys.disputesMine(userId, statusFilter),
    queryFn: () => fetchMyDisputes(statusFilter),
    enabled: verified,
  });
  const staff = useQuery({
    queryKey: queryKeys.disputesStaff(userId, statusFilter),
    queryFn: () => fetchAdminDisputes(statusFilter),
    enabled: verified && isStaff,
  });
  return { orders, mine, staff };
}

/** Every form on an open case. Their drafts are cleared together when another case opens. */
function useCaseActions(context: DisputeActionContext, detail: DisputeDetailResponse | undefined) {
  const response = useResponseDraft(context);
  const appeal = useAppealDraft(context);
  const acceptAgreement = useAcceptAgreement(context);
  const decision = useStaffDecision(context);
  const appealResolution = useAppealResolution(context);
  const cashRefund = useCashRefund(context, detail);
  const reliability = useReliabilityNote(context, detail);
  const resetDrafts = () => {
    for (const draft of [response, appeal, decision, appealResolution, cashRefund, reliability]) draft.reset();
  };
  return { response, appeal, acceptAgreement, decision, appealResolution, cashRefund, reliability, resetDrafts };
}

/** The open case: the one the user picked, or else the first case in the visible list. */
function useOpenCase(
  lists: ReturnType<typeof useDisputeLists>,
  showStaffList: boolean,
  selectedDisputeId: string | null,
  { userId, verified }: { userId: string | null; verified: boolean },
) {
  const activeList = (showStaffList ? lists.staff.data?.items : lists.mine.data?.items) ?? [];
  const effectiveDisputeId = selectedDisputeId ?? activeList[0]?.id ?? null;
  const detail = useQuery({
    queryKey: queryKeys.disputeDetail(userId, effectiveDisputeId ?? ''),
    queryFn: () => fetchDisputeDetail(effectiveDisputeId!),
    enabled: Boolean(verified && effectiveDisputeId),
  });
  return { activeList, effectiveDisputeId, detail };
}

/** All state of the disputes page: who is signed in, the case lists, the open case and its forms. */
export function useDisputePage() {
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const session = useAccount();
  const { userId, isStaff, verified } = session;
  const tabParam = searchParams.get('tab');
  const orderIdParam = searchParams.get('orderId')?.trim() || null;
  const disputeIdParam = searchParams.get('disputeId')?.trim() || null;
  const [viewTab, setViewTab] = useState<DisputeViewTab>(() => (tabParam === 'mine' ? 'mine' : isStaff ? 'staff' : 'mine'));
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedDisputeId, setSelectedDisputeId] = useState<string | null>(null);
  const [hasManualSelection, setHasManualSelection] = useState(false);
  const [appliedStaffDefault, setAppliedStaffDefault] = useState(false);
  if (isStaff && !appliedStaffDefault && !hasManualSelection && !orderIdParam && !disputeIdParam && tabParam !== 'mine') {
    setAppliedStaffDefault(true);
    if (viewTab !== 'staff') setViewTab('staff');
  }
  const [seenLinkParam, setSeenLinkParam] = useState(`${orderIdParam ?? ''}|${disputeIdParam ?? ''}`);
  const linkKey = `${orderIdParam ?? ''}|${disputeIdParam ?? ''}`;
  if (seenLinkParam !== linkKey) {
    setSeenLinkParam(linkKey);
    setHasManualSelection(false);
  }
  const feedback = useActionFeedback();
  const lists = useDisputeLists(userId, statusFilter, verified, isStaff, orderIdParam);

  const refresh = (nextSelectedId?: string) => {
    void invalidateAfterDisputeMutation(qc);
    if (nextSelectedId) setSelectedDisputeId(nextSelectedId);
  };
  const intake = useComplaintIntake(feedback, refresh);
  useOrderIdParam({
    orderIdParam,
    disputeIdParam,
    orders: lists.orders.data?.items,
    mine: lists.mine.data?.items,
    staff: lists.staff.data?.items,
    isStaff,
    hasManualSelection,
    selectOrder: intake.setSelectedOrderId,
    selectDispute: setSelectedDisputeId,
    setViewTab,
  });

  const openCase = useOpenCase(lists, isStaff && viewTab === 'staff', selectedDisputeId, session);
  const { effectiveDisputeId } = openCase;
  const actions = useCaseActions({ disputeId: effectiveDisputeId, feedback, refresh: () => refresh() }, openCase.detail.data);
  // Opening another case clears every draft. React allows this state update during render.
  const [draftsCaseId, setDraftsCaseId] = useState(effectiveDisputeId);
  if (draftsCaseId !== effectiveDisputeId) {
    setDraftsCaseId(effectiveDisputeId);
    actions.resetDrafts();
  }

  /** Picks a case (or none, to fall back to the first one) and clears drafts and messages. */
  const selectCase = (disputeId: string | null) => {
    setSelectedDisputeId(disputeId);
    actions.resetDrafts();
    feedback.clear();
  };
  return {
    ...session, ...openCase, disputeIdParam, viewTab, statusFilter, feedback, lists, intake, actions,
    changeTab: (nextTab: DisputeViewTab) => { setHasManualSelection(true); setViewTab(nextTab); selectCase(null); },
    changeStatusFilter: (nextStatus: string) => { setHasManualSelection(true); setStatusFilter(nextStatus); selectCase(null); },
    selectDispute: (disputeId: string) => { setHasManualSelection(true); selectCase(disputeId); },
  };
}

export type DisputePageState = ReturnType<typeof useDisputePage>;
