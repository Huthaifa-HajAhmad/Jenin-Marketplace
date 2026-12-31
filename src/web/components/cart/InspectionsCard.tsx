import { ReferenceCopy } from '@web/components/ReferenceCopy';
import { ProductLink } from '@web/components/ProductLink';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { BuyerInspectionFee } from '@web/components/BuyerInspectionFee';
import { computeFulfillmentSupport, pickEffectiveMethod, visibleFulfillmentMethods } from '@web/components/cart/fulfillment-support';
import type { FulfillmentMethod } from '@web/components/cart/FulfillmentChooser';
import { Badge, Button, Card, Disclosure, Field, Select } from '@web/components/ui';
import { decideInspection, type BuyerFulfillmentRestriction, type InspectionRecordDto } from '@web/lib/api';
import {
  FULFILLMENT_LABELS_AR,
  INSPECTION_FINDING_LABELS_AR,
  INSPECTION_STATUS_LABELS_AR,
  formatDeadlineCountdown,
  formatPalestineDateTime,
  labelOrFallback,
} from '@web/lib/formatters';
import type { CheckoutHold } from '@web/lib/checkout-hold';
import { invalidateAfterOrderMutation, queryKeys } from '@web/lib/query-keys';

export const isCurrentInspection = (item: InspectionRecordDto) =>
  (item.feePayer === 'requester' && item.feeCollectionStatus === 'pending') ||
  ['requested', 'confirmed_reserved', 'report_ready'].includes(item.status);

type Decision = Awaited<ReturnType<typeof decideInspection>>;

/** Once the report is ready, the buyer chooses a supported fulfillment method and proceeds or declines. */
function InspectionDecision({
  inspection,
  nowMs,
  busy,
  buyerRestriction,
  onDecide,
}: {
  inspection: InspectionRecordDto;
  nowMs: number;
  busy: boolean;
  buyerRestriction?: BuyerFulfillmentRestriction | null;
  onDecide: (action: 'proceed_to_checkout' | 'decline', method: FulfillmentMethod) => void;
}) {
  const support = computeFulfillmentSupport([inspection.fulfillmentOptions ?? null], buyerRestriction, { hasInspectionHold: true });
  const visible = visibleFulfillmentMethods(1, support);
  const [selected, setSelected] = useState<FulfillmentMethod>(() => pickEffectiveMethod('shop_pickup', support, visible));
  const method = pickEffectiveMethod(selected, support, visible);
  const supportedMethods = visible.filter((m) => support[m].supported);
  if (inspection.status !== 'report_ready') return null;
  return (
    <>
      {inspection.decisionExpiresAt && (
        <p className="flex items-center gap-1.5 text-caption font-medium text-accent">
          <Clock className="size-4" aria-hidden="true" />
          <span>
            متبقي لقرارك <bdi dir="ltr" className="tabular-nums">{formatDeadlineCountdown(inspection.decisionExpiresAt, nowMs)}</bdi>
            {' '}({formatPalestineDateTime(inspection.decisionExpiresAt)})
          </span>
        </p>
      )}
      {supportedMethods.length > 0 && (
        <Field label="طريقة الاستلام أو التوصيل" className="max-w-sm">
          {(control) => (
            <Select {...control} value={method} onChange={(e) => setSelected(e.target.value as FulfillmentMethod)}>
              {supportedMethods.map((m) => (
                <option key={m} value={m}>{FULFILLMENT_LABELS_AR[m]}</option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <div className="grid gap-2 sm:flex">
        <Button disabled={busy || supportedMethods.length === 0} onClick={() => onDecide('proceed_to_checkout', method)} fullWidthOnMobile>
          المتابعة لإتمام الطلب (10 دقائق)
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => onDecide('decline', method)} fullWidthOnMobile>
          تراجع وتحرير القطعة
        </Button>
      </div>
    </>
  );
}

function InspectionItem({
  inspection,
  nowMs,
  busy,
  buyerRestriction,
  highlighted,
  onDecide,
  error,
}: {
  inspection: InspectionRecordDto;
  nowMs: number;
  busy: boolean;
  buyerRestriction?: BuyerFulfillmentRestriction | null;
  highlighted: boolean;
  onDecide: (action: 'proceed_to_checkout' | 'decline', method: FulfillmentMethod) => void;
  error: string | undefined;
}) {
  return (
    <li
      id={`buyer-item-${inspection.id}`}
      className={`space-y-related py-group first:pt-0 last:pb-0 ${highlighted ? 'rounded-tile bg-info-soft/40 p-tile-pad' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ProductLink id={inspection.listingId} title={inspection.listingTitle} size={inspection.sizeLabel} photo={inspection.thumbUrl} />
        <Badge tone="info">{labelOrFallback(INSPECTION_STATUS_LABELS_AR, inspection.status)}</Badge>
      </div>
      <p className="text-caption text-ink-muted [overflow-wrap:anywhere]">
        رقم الفحص: <ReferenceCopy id={inspection.id} />
      </p>
      {inspection.status === 'requested' && <p className="text-caption font-medium text-brand">لا يلزمك إجراء الآن. تابع حالة الفحص هنا بعد تأكيد البائع.</p>}
      <BuyerInspectionFee inspection={inspection} />
      <ErrorBanner message={error} />
      {inspection.reportNotes && (
        <p className="text-caption text-ink-muted">
          نتيجة الفحص: {labelOrFallback(INSPECTION_FINDING_LABELS_AR, inspection.finding)}. {inspection.reportNotes}
        </p>
      )}
      <InspectionDecision inspection={inspection} nowMs={nowMs} busy={busy} buyerRestriction={buyerRestriction} onDecide={onDecide} />
    </li>
  );
}

/** The buyer's inspection requests. The decision (pay or decline) must be made before the timer ends. */
export function InspectionsCard({
  inspections,
  nowMs,
  userId,
  fulfillmentMethod,
  buyerRestriction,
  highlightId,
  onProceed,
  onDeclined,
}: {
  inspections: readonly InspectionRecordDto[];
  nowMs: number;
  userId: string | null;
  fulfillmentMethod?: FulfillmentMethod;
  buyerRestriction?: BuyerFulfillmentRestriction | null;
  highlightId?: string | null;
  onProceed: (session: CheckoutHold) => void;
  onDeclined: () => void;
}) {
  const qc = useQueryClient();
  const decide = useMutation({
    mutationFn: (p: { id: string; action: 'proceed_to_checkout' | 'decline'; method: FulfillmentMethod }): Promise<Decision> =>
      decideInspection(p.id, { action: p.action, fulfillmentMethod: p.method ?? fulfillmentMethod ?? 'shop_pickup' }),
    onError: () => qc.invalidateQueries({ queryKey: queryKeys.buyerInspections(userId) }),
    onSuccess: (res, vars) => {
      if (res.checkoutSessionId && res.expiresAt) {
        onProceed({ checkoutSessionId: res.checkoutSessionId, expiresAt: res.expiresAt, fulfillmentMethod: vars.method });
      } else {
        onDeclined();
      }
      return invalidateAfterOrderMutation(qc);
    },
  });

  const active = inspections.filter(isCurrentInspection);
  const past = inspections.filter((item) => !isCurrentInspection(item));
  const list = (items: readonly InspectionRecordDto[]) => (
    <ul className="list-none divide-y divide-line p-0">
      {items.map((inspection) => (
        <InspectionItem
          key={inspection.id}
          inspection={inspection}
          nowMs={nowMs}
          busy={decide.isPending}
          buyerRestriction={buyerRestriction}
          highlighted={highlightId === inspection.id}
          error={decide.variables?.id === inspection.id ? decide.error?.message : undefined}
          onDecide={(action, method) => decide.mutate({ id: inspection.id, action, method })}
        />
      ))}
    </ul>
  );
  return (
    <Card aria-labelledby="inspections-title" className="space-y-group">
      <h2 id="inspections-title" className="text-heading font-semibold text-ink">
        {active.length ? 'طلبات الفحص الحالية' : 'طلبات الفحص السابقة'}
      </h2>
      {list(active.length ? active : past)}
      {active.length > 0 && past.length > 0 && (
        <Disclosure label={<>طلبات الفحص السابقة (<bdi dir="ltr" className="tabular-nums">{past.length}</bdi>)</>} defaultOpen={past.some((item) => item.id === highlightId)}>
          {list(past)}
        </Disclosure>
      )}
    </Card>
  );
}
