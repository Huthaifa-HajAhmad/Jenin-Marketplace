import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { ReturnTerms } from '@web/components/ReturnTerms';
import { Badge, Money } from '@web/components/ui';
import { removeCartItem, type CartSellerGroup } from '@web/lib/api';

type CartItem = CartSellerGroup['items'][number];
type RemovedResult = { cancelledCheckoutSessionIds?: string[] };
import { invalidateAfterOrderMutation } from '@web/lib/query-keys';

function GroupHeading({ group }: { group: CartSellerGroup }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="m-0 text-subhead font-semibold text-ink">طلب البائع: {group.sellerDisplayName}</h3>
      {group.sellerChannel === 'merchant' ? (
        <Badge tone="accent">محل موثّق</Badge>
      ) : (
        <Badge tone="neutral">حساب شخصي</Badge>
      )}
      {group.serviceMode === 'managed' && <Badge tone="brand">خلّيها علينا</Badge>}
    </div>
  );
}

function useRemoveCartItem(onRemoved: (res?: RemovedResult) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: removeCartItem,
    onSuccess: (res) => {
      onRemoved(res);
      return invalidateAfterOrderMutation(qc);
    },
  });
}

/** One cart line. A failed removal shows its error under the line that was being removed. */
function CartItemRow({ item, remove }: { item: CartItem; remove: ReturnType<typeof useRemoveCartItem> }) {
  return (
    <li className="space-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <Link to={`/items/${item.listingId}`} className="text-subhead font-semibold text-ink no-underline hover:underline">
            {item.titleAr}
          </Link>
          <p className="m-0 text-caption text-ink-muted">
            المقاس <bdi dir="ltr">{item.sizeLabel}</bdi> · {item.colorAr} · الكمية{' '}
            <bdi dir="ltr" className="tabular-nums">{item.quantity}</bdi>
            {' '}(المتاح <bdi dir="ltr" className="tabular-nums">{item.availableStock}</bdi>)
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="text-subhead font-semibold text-ink">
            <Money agorot={item.unitPriceAgorot * item.quantity} />
          </span>
          <button
            type="button"
            disabled={remove.isPending}
            aria-label={`إزالة من السلة: ${item.titleAr}، ${item.sizeLabel}، ${item.colorAr}`}
            onClick={() => remove.mutate(item.cartItemId)}
            className="flex size-11 items-center justify-center rounded-control text-danger hover:bg-danger-soft disabled:text-ink-muted"
          >
            <Trash2 className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>
      {remove.variables === item.cartItemId && (
        <ErrorBanner message={remove.error ? `تعذّرت إزالة القطعة. ${remove.error.message}` : undefined} />
      )}
    </li>
  );
}

/** The cart items, one block per seller (each seller receives a separate order). */
export function CartGroups({
  groups,
  onRemoved,
}: {
  groups: readonly CartSellerGroup[];
  onRemoved: (res?: RemovedResult) => void;
}) {
  const remove = useRemoveCartItem(onRemoved);

  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <div key={`${group.sellerId}-${group.sellerChannel}-${group.serviceMode ?? 'self'}`} className="space-y-3">
          <GroupHeading group={group} />
          <ReturnTerms channel={group.sellerChannel} />
          <ul className="m-0 list-none divide-y divide-line p-0">
            {group.items.map((item) => <CartItemRow key={item.cartItemId} item={item} remove={remove} />)}
          </ul>
        </div>
      ))}
    </div>
  );
}
