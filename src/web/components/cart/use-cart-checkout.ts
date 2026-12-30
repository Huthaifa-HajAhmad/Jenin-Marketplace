import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { cartTotals } from '@web/components/cart/cart-totals';
import type { FulfillmentMethod } from '@web/components/cart/FulfillmentChooser';
import { pickEffectiveMethod, visibleFulfillmentMethods } from '@web/components/cart/fulfillment-support';
import { useCartData } from '@web/components/cart/use-cart-data';
import { useCheckoutNotice } from '@web/components/cart/use-checkout-notice';
import { useCheckoutClock, useCheckoutSession } from '@web/components/cart/use-checkout-session';
import { useDecisionDeadlines } from '@web/components/cart/use-decision-deadlines';
import { useFulfillmentSupport } from '@web/components/cart/use-fulfillment-support';
import { startCheckout } from '@web/lib/api';
import { invalidateAfterOrderMutation, queryKeys } from '@web/lib/query-keys';
import { useAccount } from '@web/lib/use-account';

const DEFAULT_PARCEL_FEE_AGOROT = 2000;

/** Everything the cart page shows and does, gathered so the page itself only lays out sections. */
export function useCartCheckout() {
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const { me, user, userId, verified: enabled } = useAccount();
  const { notice, setNotice, statusRef } = useCheckoutNotice();
  const [fulfillmentMethod, setFulfillmentMethod] = useState<FulfillmentMethod>('shop_pickup');
  const session = useCheckoutSession(searchParams, setNotice);
  const data = useCartData(userId, enabled, {
    activeSessionId: session.activeSession?.checkoutSessionId ?? null,
  });
  const support = useFulfillmentSupport(data.groups, enabled, data.cart?.buyerFulfillmentRestriction);
  const distinctSellerCount = new Set(data.groups.map((group) => group.sellerId)).size;
  const visibleMethods = visibleFulfillmentMethods(distinctSellerCount, support);
  const activeMethod = pickEffectiveMethod(fulfillmentMethod, support, visibleMethods);
  const { inspections, hasDecisionTimer } = useDecisionDeadlines(data.rawInspections, session.nowMs, userId);
  useCheckoutClock({ session, hasDecisionTimer, setNotice });

  useEffect(() => {
    if (!session.activeSession || !data.cartQuery.isSuccess || data.cartQuery.isFetching) return;
    if (data.cart?.heldSession?.checkoutSessionId === session.activeSession.checkoutSessionId) return;
    session.endSession();
    setNotice({
      text: 'أُلغي الحجز المؤقت السابق أو انتهت صلاحيته. راجع السلة المحدّثة وابدأ الحجز من جديد.',
      tone: 'warning',
      focus: true,
    });
  }, [session, data.cartQuery.isSuccess, data.cartQuery.isFetching, data.cart?.heldSession, setNotice]);

  const parcelFeeAgorot = data.cart?.defaultParcelDeliveryFeeAgorot ?? DEFAULT_PARCEL_FEE_AGOROT;
  const start = useMutation({
    mutationFn: () => {
      const totals = cartTotals(data.groups, activeMethod, parcelFeeAgorot);
      return startCheckout({
        fulfillmentMethod: activeMethod,
        expectedItemsAgorot: totals.itemsAgorot,
        expectedDeliveryFeeAgorot: totals.deliveryAgorot,
      });
    },
    onSuccess: (res) => {
      session.beginSession(res, 'تم حجز القطع لمدة 10 دقائق. أكمل الإرسال قبل انتهاء المؤقت.');
      return invalidateAfterOrderMutation(qc);
    },
    onError: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.cart(userId) }),
        qc.invalidateQueries({ queryKey: queryKeys.myOffers(userId) }),
        qc.invalidateQueries({ queryKey: queryKeys.navCounts(userId) }),
      ]),
  });

  /** Removing an item may cancel the running hold, because the cart it reserved has changed. */
  function onItemRemoved(res?: { cancelledCheckoutSessionIds?: string[]; restoredInspectionIds?: string[] }) {
    start.reset();
    if (!session.isCancelledBy(res?.cancelledCheckoutSessionIds)) {
      setNotice({ text: 'تمت إزالة القطعة من السلة.', focus: true });
      return;
    }
    session.endSession();
    const restoredNote = (res?.restoredInspectionIds?.length ?? 0) > 0
      ? ' أُعيد طلب الفحص إلى صفحة طلباتي.'
      : '';
    setNotice({ text: `تمت إزالة القطعة وأُلغي الحجز المؤقت لتحديث السلة.${restoredNote}`, tone: 'warning', focus: true });
  }

  const paymentNote = me.data?.pilotPayments ?? 'cash_only';
  return {
    me, user, userId, notice, setNotice, statusRef, session, ...data, inspections,
    support, visibleMethods, activeMethod, setFulfillmentMethod, start, onItemRemoved, parcelFeeAgorot, paymentNote,
  };
}

export type CartCheckoutState = ReturnType<typeof useCartCheckout>;
