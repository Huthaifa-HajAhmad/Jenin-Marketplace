import type { SellerChannel } from '@domain/pricing/fees';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ImageOff, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { ReturnTerms } from '@web/components/ReturnTerms';
import { Badge, Money } from '@web/components/ui';
import { removeCartItem, type CartSellerGroup } from '@web/lib/api';
import { invalidateAfterOrderMutation } from '@web/lib/query-keys';

type CartItem = CartSellerGroup['items'][number];
type RemovedResult = { cancelledCheckoutSessionIds?: string[]; restoredInspectionIds?: string[] };

function GroupHeading({ group }: { group: CartSellerGroup }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="text-subhead font-semibold text-ink">طلب البائع: {group.sellerDisplayName}</h3>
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

function ItemPhoto({ item }: { item: CartItem }) {
  return item.thumbUrl ? (
    <img src={item.thumbUrl} alt="" loading="lazy" className="aspect-[4/5] w-18 shrink-0 rounded-control bg-sunken object-cover" />
  ) : (
    <span className="flex aspect-[4/5] w-18 shrink-0 items-center justify-center rounded-control bg-sunken text-ink-muted">
      <ImageOff className="size-5" aria-hidden="true" />
    </span>
  );
}

/** One cart line. A failed removal shows its error under the line that was being removed. */
function CartItemRow({ item, isHeld, remove }: { item: CartItem; isHeld: boolean; remove: ReturnType<typeof useRemoveCartItem> }) {
  const isLeaving = remove.isPending && remove.variables === item.cartItemId;
  // The buyer's own hold also lowers the stock, so a held item is not missing.
  const isMissing = !isHeld && item.availableStock < item.quantity;
  return (
    <li className={`space-y-related py-group transition-opacity duration-200 first:pt-0 last:pb-0 ${isLeaving ? 'opacity-50' : ''}`}>
      <div className="flex items-center gap-group">
        <ItemPhoto item={item} />
        <div className="min-w-0 flex-1 space-y-tight">
          <Link to={`/items/${item.listingId}`} className="inline-flex min-h-11 items-center text-subhead font-semibold text-ink no-underline hover:underline">
            {item.titleAr}
          </Link>
          <p className="text-caption text-ink-muted">
            المقاس <bdi dir="ltr">{item.sizeLabel}</bdi> · {item.colorAr}
            {item.quantity > 1 && <> · الكمية <bdi dir="ltr" className="tabular-nums">{item.quantity}</bdi></>}
          </p>
          <p className="text-subhead font-semibold text-ink"><Money agorot={item.unitPriceAgorot * item.quantity} /></p>
          {(item.offerNoticeAr || item.offerExpired) && (
            <p className="text-caption font-medium text-accent">
              {item.offerNoticeAr ?? 'انتهت مهلة السعر المتفق عليه وعاد السعر الأصلي.'}
            </p>
          )}
          {isMissing && <p className="text-caption font-medium text-danger">غير متوفرة حالياً</p>}
        </div>
        {item.removable !== false && (
          <button
            type="button"
            disabled={remove.isPending}
            aria-label={`إزالة من السلة: ${item.titleAr}، ${item.sizeLabel}، ${item.colorAr}`}
            onClick={() => remove.mutate(item.cartItemId)}
            className="flex size-11 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors duration-150 hover:bg-danger-soft hover:text-danger"
          >
            <Trash2 className="size-5" aria-hidden="true" />
          </button>
        )}
      </div>
      {remove.variables === item.cartItemId && (
        <ErrorBanner message={remove.error ? `تعذّرت إزالة القطعة. ${remove.error.message}` : undefined} />
      )}
    </li>
  );
}

const CHANNEL_NAMES: Record<SellerChannel, string> = { merchant: 'المحلات', personal: 'الحسابات الشخصية' };

/** Every return rule that applies to this cart, once. Rules differ only between shops and personal accounts. */
function CartReturnTerms({ groups }: { groups: readonly CartSellerGroup[] }) {
  const channels = [...new Set(groups.map((group) => group.sellerChannel))];
  return (
    <div className="space-y-3 border-t border-line pt-4">
      {channels.map((channel) => (
        <div key={channel}>
          {channels.length > 1 && <p className="text-caption font-semibold text-ink">{CHANNEL_NAMES[channel]}</p>}
          <ReturnTerms channel={channel} />
        </div>
      ))}
    </div>
  );
}

/** The cart items, one block per seller (each seller receives a separate order). */
export function CartGroups({
  groups,
  isHeld,
  onRemoved,
}: {
  groups: readonly CartSellerGroup[];
  /** True while a checkout hold reserves these items for the buyer. */
  isHeld: boolean;
  onRemoved: (res?: RemovedResult) => void;
}) {
  const remove = useRemoveCartItem(onRemoved);

  return (
    <div className="space-y-cluster">
      {groups.map((group) => (
        <div key={`${group.sellerId}-${group.sellerChannel}-${group.serviceMode ?? 'self'}`} className="space-y-group">
          <GroupHeading group={group} />
          <ul className="list-none divide-y divide-line p-0">
            {group.items.map((item) => <CartItemRow key={item.cartItemId} item={item} isHeld={isHeld} remove={remove} />)}
          </ul>
        </div>
      ))}
      <CartReturnTerms groups={groups} />
    </div>
  );
}
