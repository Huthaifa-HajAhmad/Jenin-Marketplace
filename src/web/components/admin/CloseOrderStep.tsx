import { useState } from 'react';
import { ORDER_CLOSE_CAUSES, ORDER_CLOSE_CAUSE_LABELS_AR, canStaffCloseOrder, type OrderCloseCause } from '@domain/orders/closing';
import type { TransitionGuardInput } from '@domain/orders/state-machine';
import { ErrorBanner } from '@web/components/admin/Banners';
import type { AdminOrder } from '@web/components/admin/OrderRow';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { Button, Field, Select, cardClass } from '@web/components/ui';
import { closeAdminOrder } from '@web/lib/api';

/** The causes that fit this order now. The server checks the same rule again. */
function possibleCauses(order: AdminOrder) {
  const collection = { expiresAt: order.collectionExpiresAt, nowIso: new Date().toISOString() };
  return ORDER_CLOSE_CAUSES.filter((cause) => canStaffCloseOrder(order as TransitionGuardInput, cause, collection).ok);
}

/** Ends an order that nobody paid. Staff say why, because a missed collection counts against the buyer. */
export function CloseOrderStep({ order }: { order: AdminOrder }) {
  const causes = possibleCauses(order);
  const [cause, setCause] = useState<OrderCloseCause>(causes[0]!);
  const close = useStaffAction(() => closeAdminOrder(order.id, cause));
  return (
    <div className={cardClass('sunken', 'w-full space-y-3 text-body sm:w-80')}>
      <Field label="سبب الإغلاق" hint={cause === 'no_show' ? 'يُسجَّل على المشتري في سجل الالتزام الذي يراه فريق المحل.' : undefined}>
        {(control) => (
          <Select {...control} value={cause} onChange={(e) => setCause(e.target.value as OrderCloseCause)}>
            {causes.map((value) => <option key={value} value={value}>{ORDER_CLOSE_CAUSE_LABELS_AR[value]}</option>)}
          </Select>
        )}
      </Field>
      <p className="text-caption text-ink">يُلغى الطلب دون تسجيل أي مبلغ، وتعود القطعة للبيع. نُبلغ المشتري والبائع.</p>
      <Button variant="danger" disabled={close.isPending} onClick={() => close.mutate()} fullWidthOnMobile>تأكيد الإغلاق</Button>
      <ErrorBanner message={close.error?.message} />
    </div>
  );
}
