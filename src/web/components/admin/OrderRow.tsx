import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { QueueRow } from '@web/components/admin/QueueSection';
import { StaffReceipt } from '@web/components/StaffReceipt';
import { Badge, Button, Money, buttonClass } from '@web/components/ui';
import {
  completeOrderHandover,
  markOrderArrivedAtHub,
  placeDisputeHold,
  type fetchAdminOrders,
} from '@web/lib/api';
import { executeAdminFullRefund } from '@web/lib/refund-api';
import {
  CUSTODY_STATUS_LABELS_AR,
  ORDER_STATUS_LABELS_AR,
  labelOrFallback,
} from '@web/lib/formatters';

export type AdminOrder = Awaited<ReturnType<typeof fetchAdminOrders>>['items'][number];

function useOrderActions(order: AdminOrder) {
  const quotedFee = order.quotedDeliveryFeeAgorot ?? 0;
  const custodian = order.fulfillmentMethod === 'shop_pickup' ? 'shop' : 'courier';
  return {
    arrive: useStaffAction(() => markOrderArrivedAtHub(order.id)),
    cashHandover: useStaffAction(() =>
      completeOrderHandover(order.id, {
        custodian,
        actualCollectedAgorot: order.subtotalAgorot + quotedFee,
        deliveryFeeAgorot: quotedFee,
      }),
    ),
    hold: useStaffAction(() => placeDisputeHold(order.id, 'تعليق نزاع إداري')),
    refund: useStaffAction(() => executeAdminFullRefund(order.id, { reason: 'استرداد كامل للطلب' })),
  };
}

function OpenOrderActions({
  order,
  staffReceipts,
  actions,
  busy,
}: {
  order: AdminOrder;
  staffReceipts: boolean;
  actions: ReturnType<typeof useOrderActions>;
  busy: boolean;
}) {
  const quotedFee = order.quotedDeliveryFeeAgorot ?? 0;
  const canArrive =
    order.custodyStatus === 'with_seller' &&
    order.status === 'confirmed_preparing' &&
    order.fulfillmentMethod !== 'direct_courier';
  return (
    <>
      {canArrive && (
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => actions.arrive.mutate()}>
          وصول للمركز
        </Button>
      )}
      {staffReceipts ? (
        <StaffReceipt
          label="تسجيل الدفع والتسليم"
          amount={order.subtotalAgorot + quotedFee}
          chooseCustodian
          defaultCustodian={order.fulfillmentMethod === 'shop_pickup' ? 'shop' : 'courier'}
          record={(receiptRef, custodian) =>
            completeOrderHandover(order.id, {
              receiptRef,
              custodian,
              actualCollectedAgorot: order.subtotalAgorot + quotedFee,
              deliveryFeeAgorot: quotedFee,
            })
          }
        />
      ) : (
        <Button size="sm" disabled={busy} onClick={() => actions.cashHandover.mutate()}>
          تسليم وتحصيل نقدي
        </Button>
      )}
    </>
  );
}

/** A full refund: staff who hand back cash themselves record a receipt, others press one button. */
function FullRefundAction({ order, staffReceipts, actions, busy }: {
  order: AdminOrder;
  staffReceipts: boolean;
  actions: ReturnType<typeof useOrderActions>;
  busy: boolean;
}) {
  const refundAmount = order.subtotalAgorot + (order.deliveryFeeAgorot ?? 0);
  if (!staffReceipts) {
    return (
      <Button variant="danger" size="sm" disabled={busy} onClick={() => actions.refund.mutate()}>
        استرداد كامل
      </Button>
    );
  }
  return (
    <StaffReceipt
      label="استرداد كامل"
      amount={refundAmount}
      record={(ref) => executeAdminFullRefund(order.id, { reason: 'استرداد كامل للطلب', receiptRef: ref, actualRefundedAgorot: refundAmount })}
    />
  );
}

function CompletedOrderActions({
  order,
  staffReceipts,
  actions,
  busy,
}: {
  order: AdminOrder;
  staffReceipts: boolean;
  actions: ReturnType<typeof useOrderActions>;
  busy: boolean;
}) {
  const isCollected = order.paymentStatus === 'collected';
  const needsDisputePage = Boolean(order.hasBlockingDisputeCase) || order.isDisputed || order.paymentStatus === 'partially_refunded';
  const canDirectFullRefund = isCollected && !order.hasBlockingDisputeCase;
  return (
    <>
      {isCollected && !order.isDisputed && (
        <Button variant="danger" size="sm" disabled={busy} onClick={() => actions.hold.mutate()}>
          تعليق نزاع
        </Button>
      )}
      {canDirectFullRefund && <FullRefundAction order={order} staffReceipts={staffReceipts} actions={actions} busy={busy} />}
      {needsDisputePage && (
        <Link to={`/disputes?orderId=${encodeURIComponent(order.id)}`} className={buttonClass({ variant: 'secondary', size: 'sm' })}>
          {order.isDisputed ? 'متابعة الاسترداد من صفحة النزاعات' : 'إكمال الاسترداد من صفحة النزاعات'}
        </Link>
      )}
    </>
  );
}

export function OrderRow({
  order,
  staffReceipts,
  groupControls,
}: {
  order: AdminOrder;
  staffReceipts: boolean;
  groupControls?: ReactNode;
}) {
  const actions = useOrderActions(order);
  const busy = Object.values(actions).some((action) => action.isPending);
  const isOpen = order.status !== 'completed' && order.status !== 'cancelled';
  const failure = Object.values(actions).find((action) => action.error)?.error;

  return (
    <QueueRow
      details={
        <>
          <p className="m-0 flex flex-wrap items-center gap-2 text-subhead font-semibold text-ink">
            <span>
              طلب <bdi dir="ltr">#{order.id.slice(0, 8)}</bdi> — <Money agorot={order.subtotalAgorot} />
            </span>
            {order.isDisputed && <Badge tone="danger">متنازع عليه</Badge>}
          </p>
          <p className="m-0">
            {labelOrFallback(ORDER_STATUS_LABELS_AR, order.status)} · {labelOrFallback(CUSTODY_STATUS_LABELS_AR, order.custodyStatus)}
          </p>
        </>
      }
      actions={
        isOpen ? (
          <OpenOrderActions order={order} staffReceipts={staffReceipts} actions={actions} busy={busy} />
        ) : order.status === 'completed' ? (
          <CompletedOrderActions order={order} staffReceipts={staffReceipts} actions={actions} busy={busy} />
        ) : null
      }
      footer={
        <>
          {groupControls}
          <ErrorBanner message={failure?.message} />
        </>
      }
    />
  );
}
