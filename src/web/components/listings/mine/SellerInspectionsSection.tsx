import { useMutation, useQueryClient } from '@tanstack/react-query';
import { OPTIONAL_INSPECTION_FEE_AGOROT } from '@domain/pricing/fees';
import { Notice, errorText } from '@web/components/listings/Notice';
import { Button, Card, Money } from '@web/components/ui';
import { confirmInspection, type InspectionRecordDto } from '@web/lib/api';
import { INSPECTION_STATUS_LABELS_AR, labelOrFallback } from '@web/lib/formatters';
import { invalidateAfterOrderMutation } from '@web/lib/query-keys';

/** Paid inspection requests from buyers; confirming reserves the piece for the inspection. */
export function SellerInspectionsSection({ inspections }: { inspections: InspectionRecordDto[] }) {
  const client = useQueryClient();
  const confirm = useMutation({
    mutationFn: confirmInspection,
    onSuccess: () => invalidateAfterOrderMutation(client),
  });
  const error = errorText(confirm.error);
  if (inspections.length === 0) return null;

  return (
    <Card aria-labelledby="seller-inspections-title" className="space-y-3">
      <h2 id="seller-inspections-title" className="m-0 text-heading font-bold text-ink">
        طلبات الفحص الواردة (<Money agorot={OPTIONAL_INSPECTION_FEE_AGOROT} />)
      </h2>
      {error && <Notice tone="error">{error}</Notice>}
      <ul className="m-0 list-none space-y-2 p-0">
        {inspections.map((inspection) => (
          <li key={inspection.id} className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-sunken p-3 text-body">
            <span>
              {inspection.listingTitle} (<bdi dir="ltr">{inspection.sizeLabel}</bdi>) · {labelOrFallback(INSPECTION_STATUS_LABELS_AR, inspection.status)}
            </span>
            {inspection.status === 'requested' && (
              <Button size="sm" disabled={confirm.isPending} onClick={() => confirm.mutate(inspection.id)}>
                تأكيد وحجز للفحص
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
