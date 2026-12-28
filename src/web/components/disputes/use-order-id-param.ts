import { useEffect, useRef } from 'react';
import type { AccessibleDisputeOrderDto, DisputeCaseDto } from '@web/lib/disputes-api';

export type DisputeViewTab = 'mine' | 'staff';

interface OrderIdParamInput {
  orderIdParam: string | null;
  disputeIdParam?: string | null;
  orders: AccessibleDisputeOrderDto[] | undefined;
  mine: DisputeCaseDto[] | undefined;
  staff: DisputeCaseDto[] | undefined;
  isStaff: boolean;
  hasManualSelection?: boolean;
  selectOrder: (orderId: string) => void;
  selectDispute: (disputeId: string) => void;
  setViewTab: (tab: DisputeViewTab) => void;
}

/** The existing case for an order: the user's own cases first, then (for staff) the staff list. */
function findCaseForOrder(
  orderId: string,
  { mine, staff, isStaff }: Pick<OrderIdParamInput, 'mine' | 'staff' | 'isStaff'>,
): { tab: DisputeViewTab; id: string } | null {
  const mineMatch = mine?.find((d) => d.orderId === orderId);
  if (mineMatch) return { tab: 'mine', id: mineMatch.id };
  const staffMatch = isStaff ? staff?.find((d) => d.orderId === orderId) : undefined;
  return staffMatch ? { tab: 'staff', id: staffMatch.id } : null;
}

/**
 * Follows a link such as /disputes?orderId=... once per order id: it fills the complaint form
 * with that order, or opens the case already filed for it.
 */
export function useOrderIdParam(input: OrderIdParamInput) {
  const { orderIdParam, disputeIdParam = null, orders, mine, staff, isStaff, hasManualSelection = false, selectOrder, selectDispute, setViewTab } = input;
  const appliedOrderParamRef = useRef<string | null>(null);
  const appliedDisputeParamRef = useRef<string | null>(null);
  const appliedDirectDisputeRef = useRef<string | null>(null);
  const appliedDirectTabRef = useRef<string | null>(null);

  useEffect(() => {
    if (!disputeIdParam || hasManualSelection) return;
    if (appliedDirectDisputeRef.current !== disputeIdParam) {
      appliedDirectDisputeRef.current = disputeIdParam;
      selectDispute(disputeIdParam);
    }
    if (appliedDirectTabRef.current === disputeIdParam) return;
    if (mine?.some((d) => d.id === disputeIdParam)) {
      appliedDirectTabRef.current = disputeIdParam;
      setViewTab('mine');
    } else if (isStaff && staff?.some((d) => d.id === disputeIdParam)) {
      appliedDirectTabRef.current = disputeIdParam;
      setViewTab('staff');
    }
  }, [disputeIdParam, mine, staff, isStaff, hasManualSelection, selectDispute, setViewTab]);

  useEffect(() => {
    if (!orderIdParam || hasManualSelection) return;
    const matchOrder =
      appliedOrderParamRef.current !== orderIdParam ? orders?.find((o) => o.id === orderIdParam) : undefined;
    if (matchOrder) {
      appliedOrderParamRef.current = orderIdParam;
      if (matchOrder.canOpenDispute) {
        selectOrder(matchOrder.id);
      } else if (matchOrder.activeDisputeId) {
        // Open the case now; the case lists below still switch to the tab it belongs to once they load.
        selectDispute(matchOrder.activeDisputeId);
      }
    }
    if (appliedDisputeParamRef.current === orderIdParam) return;
    const match = findCaseForOrder(orderIdParam, { mine, staff, isStaff });
    if (match) {
      appliedDisputeParamRef.current = orderIdParam;
      setViewTab(match.tab);
      selectDispute(match.id);
    }
  }, [orderIdParam, orders, mine, staff, isStaff, hasManualSelection, selectOrder, selectDispute, setViewTab]);
}
