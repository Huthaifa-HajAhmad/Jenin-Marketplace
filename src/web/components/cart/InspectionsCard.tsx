import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { BuyerInspectionFee } from '@web/components/BuyerInspectionFee';
import { Badge, Button, Card } from '@web/components/ui';
import { decideInspection, type InspectionRecordDto } from '@web/lib/api';
import {
  INSPECTION_FINDING_LABELS_AR,
  INSPECTION_STATUS_LABELS_AR,
  formatDeadlineCountdown,
  formatPalestineDateTime,
  labelOrFallback,
  shortReference,
} from '@web/lib/formatters';
import type { FulfillmentMethod } from '@web/components/cart/FulfillmentChooser';
import type { CheckoutHold } from '@web/lib/checkout-hold';
import { invalidateAfterOrderMutation, queryKeys } from '@web/lib/query-keys';

type Decision = Awaited<ReturnType<typeof decideInspection>>;

/** Once the report is ready, the buyer sees the time left and chooses to pay or to release the item. */
function InspectionDecision({ inspection, nowMs, busy, onDecide }: {
  inspection: InspectionRecordDto;
  nowMs: number;
  busy: boolean;
  onDecide: (action: 'proceed_to_checkout' | 'decline') => void;
}) {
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
      <div className="grid gap-2 sm:flex">
        <Button disabled={busy} onClick={() => onDecide('proceed_to_checkout')} fullWidthOnMobile>
          المتابعة للدفع (10 دقائق)
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => onDecide('decline')} fullWidthOnMobile>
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
  onDecide,
  error,
}: {
  inspection: InspectionRecordDto;
  nowMs: number;
  busy: boolean;
  onDecide: (action: 'proceed_to_checkout' | 'decline') => void;
  error: string | undefined;
}) {
  return (
    <li className="space-y-2 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-subhead font-semibold text-ink">
          {inspection.listingTitle} — <bdi dir="ltr">{inspection.sizeLabel}</bdi>
        </span>
        <Badge tone="info">{labelOrFallback(INSPECTION_STATUS_LABELS_AR, inspection.status)}</Badge>
      </div>
      <p className="text-caption text-ink-muted [overflow-wrap:anywhere]">
        رقم الفحص: <bdi dir="ltr">{shortReference(inspection.id)}</bdi>
      </p>
      <BuyerInspectionFee inspection={inspection} />
      <ErrorBanner message={error} />
      {inspection.reportNotes && (
        <p className="text-caption text-ink-muted">
          نتيجة الفحص: {labelOrFallback(INSPECTION_FINDING_LABELS_AR, inspection.finding)}. {inspection.reportNotes}
        </p>
      )}
      <InspectionDecision inspection={inspection} nowMs={nowMs} busy={busy} onDecide={onDecide} />
    </li>
  );
}

/** The buyer's inspection requests. The decision (pay or decline) must be made before the timer ends. */
export function InspectionsCard({
  inspections,
  nowMs,
  userId,
  fulfillmentMethod,
  onProceed,
  onDeclined,
}: {
  inspections: readonly InspectionRecordDto[];
  nowMs: number;
  userId: string | null;
  fulfillmentMethod: FulfillmentMethod;
  onProceed: (session: CheckoutHold) => void;
  onDeclined: () => void;
}) {
  const qc = useQueryClient();
  const decide = useMutation({
    mutationFn: (p: { id: string; action: 'proceed_to_checkout' | 'decline' }): Promise<Decision> =>
      decideInspection(p.id, { action: p.action, fulfillmentMethod }),
    onError: () => qc.invalidateQueries({ queryKey: queryKeys.buyerInspections(userId) }),
    onSuccess: (res) => {
      if (res.checkoutSessionId && res.expiresAt) onProceed({ checkoutSessionId: res.checkoutSessionId, expiresAt: res.expiresAt, fulfillmentMethod });
      else onDeclined();
      return invalidateAfterOrderMutation(qc);
    },
  });

  return (
    <Card aria-labelledby="inspections-title" className="space-y-3">
      <h2 id="inspections-title" className="text-heading font-semibold text-ink">طلبات الفحص</h2>
      <ul className="list-none divide-y divide-line p-0">
        {inspections.map((inspection) => (
          <InspectionItem
            key={inspection.id}
            inspection={inspection}
            nowMs={nowMs}
            busy={decide.isPending}
            error={decide.variables?.id === inspection.id ? decide.error?.message : undefined}
            onDecide={(action) => decide.mutate({ id: inspection.id, action })}
          />
        ))}
      </ul>
    </Card>
  );
}
