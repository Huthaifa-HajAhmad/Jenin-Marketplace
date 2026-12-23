import { ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CartGroups } from '@web/components/cart/CartGroups';
import { FulfillmentChooser } from '@web/components/cart/FulfillmentChooser';
import type { CartCheckoutState } from '@web/components/cart/use-cart-checkout';
import { Card, EmptyState, buttonClass } from '@web/components/ui';

/** The cart itself: items per seller, then how to receive them and the button that starts the hold. */
export function CartCard({ page }: { page: CartCheckoutState }) {
  const { groups, activeMethod, support, start } = page;
  return (
    <Card aria-labelledby="cart-title" className="space-y-5">
      <h1 id="cart-title" className="m-0 text-title font-bold text-ink">سلة المشتريات</h1>
      {groups.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="سلتك فارغة"
          action={<Link to="/" className={buttonClass()}>تصفّح القطع</Link>}
        />
      ) : (
        <>
          <CartGroups groups={groups} onRemoved={page.onItemRemoved} />
          <div className="border-t border-line pt-4">
            <FulfillmentChooser
              value={activeMethod}
              onChange={page.setFulfillmentMethod}
              support={support}
              parcelFeeAgorot={page.parcelFeeAgorot}
              canStart={support[activeMethod].supported}
              isStarting={start.isPending}
              startError={start.error?.message}
              onStart={() => start.mutate()}
            />
          </div>
        </>
      )}
    </Card>
  );
}
