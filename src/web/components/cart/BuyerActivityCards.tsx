import { InspectionsCard } from '@web/components/cart/InspectionsCard';
import { OffersCard } from '@web/components/cart/OffersCard';
import { OrdersCard } from '@web/components/cart/OrdersCard';
import type { CartCheckoutState } from '@web/components/cart/use-cart-checkout';

/** Inspection requests, price offers and past orders, each shown only when there is something in it. */
export function BuyerActivityCards({ page }: { page: CartCheckoutState }) {
  const { inspections, offers, orders, userId, setNotice } = page;
  return (
    <>
      {inspections.length > 0 && (
        <InspectionsCard
          inspections={inspections}
          nowMs={page.session.nowMs}
          userId={userId}
          fulfillmentMethod={page.activeMethod}
          onProceed={(session) => page.session.beginSession(session, 'تم تحويل حجز الفحص إلى حجز دفع لمدة 10 دقائق.')}
          onDeclined={() => setNotice({ text: 'تم إلغاء طلب الفحص وتحرير القطعة.', focus: true })}
        />
      )}

      {offers.length > 0 && (
        <OffersCard
          offers={offers}
          userId={userId}
          onAddedToCart={() => setNotice({ text: 'تمت إضافة العرض المقبول إلى السلة.' })}
        />
      )}

      {orders.length > 0 && (
        <OrdersCard
          orders={orders}
          userId={userId}
          defaultParcelFeeAgorot={page.parcelFeeAgorot}
          onCancelled={() => setNotice({ text: 'تم إلغاء الطلب.', focus: true })}
          onChoiceSaved={() => setNotice({ text: 'تم تحديث قرار التجميع.', focus: true })}
        />
      )}
    </>
  );
}
