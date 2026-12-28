import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Notice, errorText } from '@web/components/listings/Notice';
import { ShopInfo } from '@web/components/shop/ShopInfo';
import { Button, Card, Field, Input, Money } from '@web/components/ui';
import { cancelSellerOrder, confirmSellerOrder, type OrderDto } from '@web/lib/api';
import {
  FULFILLMENT_LABELS_AR,
  ORDER_STATUS_LABELS_AR,
  formatPalestineDateTime,
  labelOrFallback,
  shortReference,
} from '@web/lib/formatters';
import { invalidateAfterOrderMutation } from '@web/lib/query-keys';
import { useShop } from '@web/lib/shop-api';

/** Incoming orders. A cancellation needs a short reason, which the buyer sees. */
export function SellerOrdersSection({ orders, highlightOrderId }: { orders: OrderDto[]; highlightOrderId?: string | null }) {
  const { shop } = useShop();
  if (orders.length === 0) return null;
  return (
    <Card aria-labelledby="seller-orders-title" className="space-y-3">
      <h2 id="seller-orders-title" className="text-heading font-bold text-ink">
        طلبات الشراء الواردة (<bdi dir="ltr" className="tabular-nums">{orders.length}</bdi>)
      </h2>
      <ul className="list-none space-y-2.5 p-0">
        {orders.map((order) => (
          <SellerOrderRow key={order.id} order={order} highlighted={order.id === highlightOrderId} shop={shop} />
        ))}
      </ul>
    </Card>
  );
}

function SellerOrderRow({
  order,
  highlighted,
  shop,
}: {
  order: OrderDto;
  highlighted: boolean;
  shop: ReturnType<typeof useShop>['shop'];
}) {
  const client = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const confirm = useMutation({
    mutationFn: () => confirmSellerOrder(order.id),
    onSuccess: () => invalidateAfterOrderMutation(client),
  });
  const cancel = useMutation({
    mutationFn: () => cancelSellerOrder(order.id, reason.trim()),
    onSuccess: () => invalidateAfterOrderMutation(client),
  });
  const isPending = confirm.isPending || cancel.isPending;
  const error = errorText(confirm.error) ?? errorText(cancel.error);
  const showDropoff = order.status === 'confirmed_preparing' && order.fulfillmentMethod !== 'direct_courier' && shop;

  return (
    <li
      id={`seller-order-${order.id}`}
      className={`space-y-3 rounded-tile bg-sunken p-3 ${highlighted ? 'ring-2 ring-brand' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <p className="text-subhead font-semibold text-ink">
            طلب <bdi dir="ltr">{shortReference(order.id)}</bdi> · {labelOrFallback(ORDER_STATUS_LABELS_AR, order.status)}
          </p>
          <p className="text-caption text-ink-muted">
            {labelOrFallback(FULFILLMENT_LABELS_AR, order.fulfillmentMethod)} · الإجمالي <Money agorot={order.subtotalAgorot} />
            {order.sellerProceedsAgorot !== undefined && <> · صافي ربحك <Money agorot={order.sellerProceedsAgorot} showDecimals /></>}
          </p>
          <p className="text-caption text-ink-muted">
            {order.status === 'pending_seller_confirmation'
              ? <>آخر موعد للتأكيد: {formatPalestineDateTime(order.confirmByAt)}</>
              : order.status === 'confirmed_preparing'
                ? <>موعد التسليم / الجاهزية: {formatPalestineDateTime(order.readyByAt)}</>
                : null}
          </p>
        </div>
        {order.status === 'pending_seller_confirmation' && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <Button size="sm" disabled={isPending} onClick={() => confirm.mutate()}>تأكيد التجهيز</Button>
            <Button size="sm" variant="secondary" disabled={isPending} aria-expanded={cancelOpen} onClick={() => setCancelOpen((v) => !v)} className="text-danger">
              إلغاء
            </Button>
          </div>
        )}
      </div>
      {order.items?.length > 0 && (
        <ul className="list-none space-y-1 border-t border-line pt-2 p-0 text-caption text-ink">
          {order.items.map((item) => (
            <li key={item.id}>
              {item.titleArSnapshot} (<bdi dir="ltr">{item.sizeLabel}</bdi> · {item.colorAr}) ×{' '}
              <bdi dir="ltr" className="tabular-nums">{item.quantity}</bdi>
            </li>
          ))}
        </ul>
      )}
      {showDropoff && (
        <div className="space-y-2 rounded-control bg-surface p-3 ring-1 ring-inset ring-line">
          <p className="text-caption font-semibold text-ink">سلّم القطعة في محل السوق قبل الموعد المحدد:</p>
          <ShopInfo shop={shop} />
        </div>
      )}
      {cancelOpen && order.status === 'pending_seller_confirmation' && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <Field label="سبب الإلغاء" hint={reason.trim().length < 3 ? 'اكتب 3 أحرف على الأقل' : undefined} className="flex-1">
            {(control) => <Input {...control} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: القطعة لم تعد متوفرة" />}
          </Field>
          <Button variant="danger" disabled={isPending || reason.trim().length < 3} onClick={() => cancel.mutate()} className="sm:mt-8">
            تأكيد الإلغاء
          </Button>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </li>
  );
}
