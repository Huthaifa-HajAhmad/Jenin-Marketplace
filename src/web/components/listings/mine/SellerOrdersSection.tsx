import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Notice, errorText } from '@web/components/listings/Notice';
import { ShopInfo } from '@web/components/shop/ShopInfo';
import { Button, Card, Disclosure, Field, Input, Money } from '@web/components/ui';
import { cancelSellerOrder, confirmSellerOrder, markSellerOrderReadyForCourier, type OrderDto } from '@web/lib/api';
import {
  FULFILLMENT_LABELS_AR,
  ORDER_STATUS_LABELS_AR,
  formatPalestineDateTime,
  labelOrFallback,
  shortReference,
} from '@web/lib/formatters';
import { invalidateAfterOrderMutation } from '@web/lib/query-keys';
import { useShop, whatsappLink } from '@web/lib/shop-api';

/** Incoming orders. Active orders come first with clear next steps; finished ones fold cleanly. */
export function SellerOrdersSection({
  orders,
  highlightOrderId,
  sellerHasPhone = true,
  mode = 'all',
}: {
  orders: OrderDto[];
  highlightOrderId?: string | null;
  sellerHasPhone?: boolean;
  mode?: 'all' | 'active' | 'history';
}) {
  const { shop, contact } = useShop();
  const [limit, setLimit] = useState(6);
  if (orders.length === 0) return null;

  const isActiveOrder = (o: OrderDto) => o.status !== 'completed' && o.status !== 'cancelled';
  const activeOrders = orders.filter(isActiveOrder);
  const finishedOnly = orders.filter((o) => !isActiveOrder(o));
  const isFinished = (o: OrderDto) => !isActiveOrder(o) && o.id !== highlightOrderId;
  const openOrders = orders.filter((o) => !isFinished(o));
  const finishedOrders = orders.filter(isFinished);
  const headingCount = openOrders.length > 0 ? openOrders.length : orders.length;
  const pickVisible = (rows: OrderDto[]) => {
    const head = rows.slice(0, limit);
    if (highlightOrderId && !head.some((o) => o.id === highlightOrderId)) {
      const target = rows.find((o) => o.id === highlightOrderId);
      if (target) return [...head, target];
    }
    return head;
  };
  const shownList = openOrders.length > 0 ? openOrders : pickVisible(orders);
  const renderRows = (rows: OrderDto[]) => (
    <ul className="list-none space-y-related p-0">
      {rows.map((order) => (
        <SellerOrderRow
          key={order.id}
          order={order}
          highlighted={order.id === highlightOrderId}
          sellerHasPhone={sellerHasPhone}
          shop={shop}
          contact={contact}
        />
      ))}
    </ul>
  );

  if (mode === 'active') {
    if (activeOrders.length === 0) return null;
    return (
      <Card aria-labelledby="seller-orders-title" className="space-y-group">
        <h2 id="seller-orders-title" className="text-heading font-bold text-ink">
          طلبات الشراء الواردة (<bdi dir="ltr" className="tabular-nums">{activeOrders.length}</bdi>)
        </h2>
        {renderRows(activeOrders)}
      </Card>
    );
  }
  if (mode === 'history') {
    if (finishedOnly.length === 0) return null;
    const openHistory = Boolean(highlightOrderId && finishedOnly.some((o) => o.id === highlightOrderId));
    const shownHistory = pickVisible(finishedOnly);
    return (
      <Card>
        <Disclosure
          defaultOpen={openHistory}
          label={<>سجل طلبات الشراء السابقة (<bdi dir="ltr" className="tabular-nums">{finishedOnly.length}</bdi>)</>}
        >
          <div className="space-y-related">
            {renderRows(shownHistory)}
            {finishedOnly.length > shownHistory.length && (
              <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 6)} fullWidthOnMobile>
                عرض المزيد
              </Button>
            )}
          </div>
        </Disclosure>
      </Card>
    );
  }

  return (
    <Card aria-labelledby="seller-orders-title" className="space-y-group">
      <h2 id="seller-orders-title" className="text-heading font-bold text-ink">
        طلبات الشراء الواردة (<bdi dir="ltr" className="tabular-nums">{headingCount}</bdi>)
      </h2>
      {renderRows(shownList)}
      {openOrders.length === 0 && orders.length > limit && (
        <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 6)} fullWidthOnMobile>
          عرض المزيد
        </Button>
      )}
      {openOrders.length > 0 && finishedOrders.length > 0 && (
        <Disclosure label={<>طلبات سابقة أو ملغاة (<bdi dir="ltr" className="tabular-nums">{finishedOrders.length}</bdi>)</>}>
          <div className="pt-2">{renderRows(finishedOrders)}</div>
        </Disclosure>
      )}
    </Card>
  );
}

function SellerOrderRow({
  order,
  highlighted,
  sellerHasPhone,
  shop,
  contact,
}: {
  order: OrderDto;
  highlighted: boolean;
  sellerHasPhone: boolean;
  shop: ReturnType<typeof useShop>['shop'];
  contact: ReturnType<typeof useShop>['contact'];
}) {
  const client = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [pickupPhone, setPickupPhone] = useState('');
  const confirm = useMutation({
    mutationFn: () => confirmSellerOrder(order.id),
    onSuccess: () => invalidateAfterOrderMutation(client),
  });
  const readyForCourier = useMutation({
    mutationFn: () => markSellerOrderReadyForCourier(order.id, pickupPhone),
    onSuccess: () => invalidateAfterOrderMutation(client),
  });
  const cancel = useMutation({
    mutationFn: () => cancelSellerOrder(order.id, reason.trim()),
    onSuccess: () => invalidateAfterOrderMutation(client),
  });
  const isPending = confirm.isPending || readyForCourier.isPending || cancel.isPending;
  const error = errorText(confirm.error) ?? errorText(readyForCourier.error) ?? errorText(cancel.error);
  const custody = order.custodyStatus ?? 'with_seller';
  const showHubDropoff =
    order.status === 'confirmed_preparing' && order.fulfillmentMethod !== 'direct_courier' && custody === 'with_seller';
  const showWaitingRestAtHub =
    order.status === 'confirmed_preparing' && order.fulfillmentMethod !== 'direct_courier' && custody === 'at_hub';
  const showDirectCourier =
    order.status === 'confirmed_preparing' && order.fulfillmentMethod === 'direct_courier' && custody === 'with_seller';
  const needsPickupPhone = showDirectCourier && !sellerHasPhone && !order.hasPickupPhone;

  return (
    <li
      id={`seller-order-${order.id}`}
      className={`space-y-group rounded-tile bg-sunken p-tile-pad ${highlighted ? 'ring-2 ring-brand' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <p className="text-subhead font-semibold text-ink">
            طلب <bdi dir="ltr">{shortReference(order.id)}</bdi> · {labelOrFallback(ORDER_STATUS_LABELS_AR, order.status)}
          </p>
          <p className="text-caption text-ink-muted">
            {labelOrFallback(FULFILLMENT_LABELS_AR, order.fulfillmentMethod)} · الإجمالي <Money agorot={order.subtotalAgorot} className="font-semibold text-ink" />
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
      {showHubDropoff && (
        <div className="space-y-2 rounded-control bg-surface p-3 ring-1 ring-inset ring-line">
          <p className="text-caption font-semibold text-ink">
            الخطوة التالية: سلّم القطعة في محل السوق بجنين قبل الموعد المحدد؛ يسجّل الموظف وصولها فتتحوّل تلقائياً إلى «جاهز للتسليم».
          </p>
          {shop && <ShopInfo shop={shop} />}
          {!shop && contact.whatsapp && (
            <a
              href={whatsappLink(contact.whatsapp, `مرحباً، أريد تنسيق تسليم القطعة للطلب ${shortReference(order.id)}`)}
              target="_blank"
              rel="noreferrer"
              className="inline-block text-caption font-semibold text-brand underline underline-offset-4"
            >
              التواصل مع المحل عبر واتساب لتنسيق التسليم
            </a>
          )}
        </div>
      )}
      {showWaitingRestAtHub && (
        <p className="text-caption font-medium text-brand">
          استلم المحل قطعتك وبانتظار وصول بقية قطع الطلب.
        </p>
      )}
      {showDirectCourier && (
        <div className="space-y-3 rounded-control bg-surface p-3 ring-1 ring-inset ring-line">
          <p className="text-caption font-semibold text-ink">
            الخطوة التالية: جهّز القطعة ثم اضغط عند جاهزيتها ليتم تنسيق استلام المندوب.
          </p>
          {needsPickupPhone && (
            <Field label="رقم هاتفك لتنسيق استلام المندوب" hint="يظهر لفريق السوق ومندوب التوصيل فقط.">
              {(control) => (
                <Input
                  {...control}
                  type="tel"
                  dir="ltr"
                  placeholder="059 123 4567"
                  value={pickupPhone}
                  onChange={(e) => setPickupPhone(e.target.value)}
                />
              )}
            </Field>
          )}
          <Button size="sm" disabled={isPending} onClick={() => readyForCourier.mutate()} fullWidthOnMobile>
            القطعة جاهزة لاستلام المندوب
          </Button>
        </div>
      )}
      {order.status === 'ready_for_handover' && order.custodyStatus === 'dispatched_courier' && (
        <p className="text-caption font-medium text-brand">
          استلم مندوب التوصيل القطعة وهي في الطريق للمشتري.
        </p>
      )}
      {order.status === 'ready_for_handover' && order.custodyStatus !== 'dispatched_courier' && order.fulfillmentMethod === 'direct_courier' && (
        <p className="text-caption font-medium text-brand">
          {order.custodyStatus === 'at_hub'
            ? 'القطعة في المحل وبانتظار استلام مندوب التوصيل.'
            : 'جهّزت القطعة وبانتظار استلام مندوب التوصيل.'}
        </p>
      )}
      {order.status === 'ready_for_handover' && order.custodyStatus !== 'dispatched_courier' && order.fulfillmentMethod !== 'direct_courier' && (
        <p className="text-caption font-medium text-brand">
          وصلت القطعة للمحل وبانتظار تسليمها للمشتري وتحصيل المبلغ.
        </p>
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
