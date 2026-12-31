import { useMutation, useQueryClient } from '@tanstack/react-query';
import { OPTIONAL_INSPECTION_FEE_AGOROT } from '@domain/pricing/fees';
import { Notice, errorText } from '@web/components/listings/Notice';
import { Button, Card, Disclosure, Money } from '@web/components/ui';
import { confirmInspection, type InspectionRecordDto } from '@web/lib/api';
import { INSPECTION_STATUS_LABELS_AR, labelOrFallback } from '@web/lib/formatters';
import { invalidateAfterOrderMutation } from '@web/lib/query-keys';

const isActiveInspection = (i: InspectionRecordDto) =>
  i.status === 'requested' || i.status === 'confirmed_reserved' || i.status === 'report_ready';

/** Paid inspection requests from buyers; confirming reserves the piece for the inspection. */
export function SellerInspectionsSection({
  inspections,
  highlightInspectionId,
  mode = 'all',
}: {
  inspections: InspectionRecordDto[];
  highlightInspectionId?: string | null;
  mode?: 'all' | 'active' | 'history';
}) {
  const client = useQueryClient();
  const confirm = useMutation({
    mutationFn: confirmInspection,
    onSuccess: () => invalidateAfterOrderMutation(client),
  });
  const error = errorText(confirm.error);
  if (inspections.length === 0) return null;

  const active = inspections.filter(isActiveInspection);
  const finished = inspections.filter((i) => !isActiveInspection(i));
  const renderRows = (rows: InspectionRecordDto[]) => (
    <ul className="list-none space-y-related p-0">
      {rows.map((inspection) => (
        <li
          key={inspection.id}
          id={`seller-inspection-${inspection.id}`}
          className={`flex flex-wrap items-center justify-between gap-related rounded-tile bg-sunken p-tile-pad text-body ${
            inspection.id === highlightInspectionId ? 'ring-2 ring-brand' : ''
          }`}
        >
          <span>
            {inspection.listingTitle} (<bdi dir="ltr">{inspection.sizeLabel}</bdi>) · {labelOrFallback(INSPECTION_STATUS_LABELS_AR, inspection.status)}
          </span>
          {inspection.status === 'requested' && (
            <Button size="sm" disabled={confirm.isPending} onClick={() => confirm.mutate(inspection.id)}>
              تأكيد وحجز للفحص
            </Button>
          )}
          {inspection.status === 'confirmed_reserved' && (
            <p className="w-full text-caption text-ink-muted">
              الخطوة التالية: سلّم القطعة في محل السوق لإتمام الفحص.
            </p>
          )}
        </li>
      ))}
    </ul>
  );

  if (mode === 'active' && active.length === 0) return null;
  if (mode === 'history') {
    if (active.length > 0 || finished.length === 0) return null;
    return (
      <Card>
        <Disclosure
          defaultOpen={Boolean(highlightInspectionId && finished.some((i) => i.id === highlightInspectionId))}
          label={<>فحوصات سابقة (<bdi dir="ltr" className="tabular-nums">{finished.length}</bdi>)</>}
        >
          {renderRows(finished)}
        </Disclosure>
      </Card>
    );
  }

  return (
    <Card aria-labelledby="seller-inspections-title" className="space-y-group">
      <h2 id="seller-inspections-title" className="text-heading font-bold text-ink">
        طلبات الفحص الواردة (<Money agorot={OPTIONAL_INSPECTION_FEE_AGOROT} />)
      </h2>
      {error && <Notice tone="error">{error}</Notice>}
      {renderRows(active.length > 0 ? active : inspections)}
      {active.length > 0 && finished.length > 0 && (
        <Disclosure
          defaultOpen={Boolean(highlightInspectionId && finished.some((i) => i.id === highlightInspectionId))}
          label={<>فحوصات سابقة (<bdi dir="ltr" className="tabular-nums">{finished.length}</bdi>)</>}
        >
          <div className="pt-2">{renderRows(finished)}</div>
        </Disclosure>
      )}
    </Card>
  );
}
