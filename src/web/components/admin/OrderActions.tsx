import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { CloseOrderStep } from '@web/components/admin/CloseOrderStep';
import type { AdminOrder } from '@web/components/admin/OrderRow';
import { canDispatchOrder, custodianOf, openOrderStep } from '@web/components/admin/order-steps';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { StaffReceipt } from '@web/components/StaffReceipt';
import { Button, Money, buttonClass, cardClass } from '@web/components/ui';
import { completeOrderHandover, dispatchAdminOrderToCourier, markOrderArrivedAtHub, placeDisputeHold } from '@web/lib/api';
import { executeAdminFullRefund } from '@web/lib/refund-api';

export interface OrderActionProps {
  order: AdminOrder;
  staffReceipts: boolean;
  /** Called with the recorded receipt number. The row itself changes or moves after a payment. */
  onRecorded: (label: string, receiptRef: string) => void;
  /** Optional callback for non-receipt status confirmations shown at queue level. */
  onNotice?: (message: string) => void;
}

/** A step without a receipt form: one sentence about what will happen, then the button that does it. */
function ConfirmStep({ children, label, variant, action }: {
  children: ReactNode;
  label: string;
  variant?: 'danger';
  action: () => Promise<unknown>;
}) {
  const run = useStaffAction(action);
  return (
    <div className={cardClass('sunken', 'w-full animate-reveal space-y-3 text-body sm:w-80')}>
      <p className="text-caption text-ink">{children}</p>
      <Button variant={variant} disabled={run.isPending || run.isSuccess} onClick={() => run.mutate()} fullWidthOnMobile>{label}</Button>
      <ErrorBanner message={run.error?.message} />
    </div>
  );
}

function HandoverStep({ order, staffReceipts, onRecorded }: OrderActionProps) {
  const fee = order.quotedDeliveryFeeAgorot ?? 0;
  const amount = order.subtotalAgorot + fee;
  const payload = { actualCollectedAgorot: amount, deliveryFeeAgorot: fee };
  if (!staffReceipts) {
    return (
      <ConfirmStep label="تأكيد التسليم والتحصيل" action={() => completeOrderHandover(order.id, { ...payload, custodian: custodianOf(order) })}>
        استلم المشتري القطعة ودفع <Money agorot={amount} />.
      </ConfirmStep>
    );
  }
  return (
    <StaffReceipt
      label="تأكيد التسليم والتحصيل"
      amount={amount}
      defaultCustodian={custodianOf(order)}
      record={async (receiptRef, custodian) => {
        await completeOrderHandover(order.id, { ...payload, receiptRef, custodian });
        onRecorded('تسليم الطلب', receiptRef);
      }}
    />
  );
}

function RefundStep({ order, staffReceipts, onRecorded }: OrderActionProps) {
  const amount = order.subtotalAgorot + (order.deliveryFeeAgorot ?? 0);
  const reason = 'استرداد كامل للطلب';
  if (!staffReceipts) {
    return (
      <ConfirmStep label="تأكيد الاسترداد" variant="danger" action={() => executeAdminFullRefund(order.id, { reason })}>
        نعيد للمشتري <Money agorot={amount} /> ونلغي ربح البائع والعمولة.
      </ConfirmStep>
    );
  }
  return (
    <StaffReceipt
      label="تأكيد الاسترداد"
      amount={amount}
      record={async (receiptRef) => {
        await executeAdminFullRefund(order.id, { reason, receiptRef, actualRefundedAgorot: amount });
        onRecorded('استرداد المبلغ', receiptRef);
      }}
    />
  );
}

function OpenOrderActions(props: OrderActionProps) {
  const { order } = props;
  const [panel, setPanel] = useState<'dispatch' | 'handover' | 'close' | null>(null);
  const arrive = useStaffAction(() =>
    markOrderArrivedAtHub(order.id).then((res) => {
      props.onNotice?.('سُجّل وصول القطعة إلى المحل.');
      return res;
    }),
  );
  const dispatch = useStaffAction(() =>
    dispatchAdminOrderToCourier(order.id).then((res) => {
      setPanel(null);
      props.onNotice?.('تم تسليم الطلب للمندوب. بانتظار تأكيد التسليم للمشتري.');
      return res;
    }),
  );
  const step = openOrderStep(order);
  const showDispatch = canDispatchOrder(order);
  const toggle = (next: 'dispatch' | 'handover' | 'close') => setPanel(panel === next ? null : next);
  return (
    <div className="grid w-full gap-3 sm:w-auto sm:justify-items-end">
      {step === 'wait' && !showDispatch && <p className="text-caption text-ink-muted">الخطوة التالية: ننتظر تأكيد البائع.</p>}
      <fieldset disabled={dispatch.isPending || arrive.isPending} className="flex min-w-0 flex-wrap gap-2">
        {step === 'arrive' && <Button size="sm" disabled={arrive.isPending} onClick={() => arrive.mutate()}>وصلت القطعة إلى المحل</Button>}
        {showDispatch && <Button size="sm" aria-expanded={panel === 'dispatch'} onClick={() => toggle('dispatch')}>تسليم للمندوب</Button>}
        {step === 'handover' && <Button variant={showDispatch ? 'secondary' : 'primary'} size="sm" aria-expanded={panel === 'handover'} onClick={() => toggle('handover')}>{showDispatch ? 'استلم المشتري ودفع بالفعل' : 'تسليم وتحصيل المبلغ'}</Button>}
        <Button variant="ghost" className="text-danger!" size="sm" aria-expanded={panel === 'close'} onClick={() => toggle('close')}>إغلاق الطلب</Button>
      </fieldset>
      <ErrorBanner message={arrive.error?.message ?? dispatch.error?.message} />
      {showDispatch && panel === 'dispatch' && (
        <div className={cardClass('sunken', 'w-full min-w-0 animate-reveal space-y-related sm:w-80')}>
          <p className="text-caption">استلم المندوب الطلب للتوصيل. سيبقى المبلغ بانتظار التحصيل من المشتري.</p>
          <Button fullWidthOnMobile disabled={dispatch.isPending || dispatch.isSuccess} onClick={() => dispatch.mutate()}>تأكيد استلام المندوب</Button>
        </div>
      )}
      {step === 'handover' && panel === 'handover' && <div className={props.staffReceipts ? 'w-full min-w-0 animate-reveal' : 'w-full min-w-0'}><HandoverStep {...props} /></div>}
      {panel === 'close' && <div className="w-full min-w-0 animate-reveal"><CloseOrderStep order={order} /></div>}
    </div>
  );
}

function CompletedOrderActions(props: OrderActionProps) {
  const { order } = props;
  const [panel, setPanel] = useState<'hold' | 'refund' | null>(null);
  const isCollected = order.paymentStatus === 'collected';
  const canHold = isCollected && !order.isDisputed;
  const canRefund = isCollected && !order.hasBlockingDisputeCase;
  const needsDisputePage = order.hasBlockingDisputeCase || order.isDisputed || order.paymentStatus === 'partially_refunded';
  const toggle = (next: 'hold' | 'refund') => setPanel(panel === next ? null : next);
  return (
    <div className="grid w-full gap-3 sm:w-auto sm:justify-items-end">
      <div className="flex flex-wrap gap-2">
        {canHold && <Button variant="secondary" size="sm" aria-expanded={panel === 'hold'} onClick={() => toggle('hold')}>إيقاف صرف مبلغ البائع</Button>}
        {canRefund && <Button variant="danger" size="sm" aria-expanded={panel === 'refund'} onClick={() => toggle('refund')}>استرداد كامل للمشتري</Button>}
        {needsDisputePage && (
          <Link to={`/disputes?orderId=${encodeURIComponent(order.id)}`} className={buttonClass({ variant: 'secondary', size: 'sm' })}>
            {order.isDisputed ? 'متابعة النزاع' : 'الاسترداد من صفحة النزاعات'}
          </Link>
        )}
      </div>
      {canHold && panel === 'hold' && (
        <ConfirmStep label="تأكيد الإيقاف" action={() => placeDisputeHold(order.id, 'تعليق نزاع إداري')}>
          لا يُصرف مبلغ البائع حتى يُحلّ الخلاف مع المشتري. لا يعيد هذا أي مبلغ للمشتري.
        </ConfirmStep>
      )}
      {canRefund && panel === 'refund' && <RefundStep {...props} />}
    </div>
  );
}

/** The buttons of one order: only what can be done now, and each form opens on demand. */
export function OrderActions(props: OrderActionProps) {
  if (props.order.status === 'cancelled') return null;
  return props.order.status === 'completed' ? <CompletedOrderActions {...props} /> : <OpenOrderActions {...props} />;
}
