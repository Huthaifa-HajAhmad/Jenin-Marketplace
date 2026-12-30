import { DEFECT_LABELS_AR, MEASUREMENT_META, type MeasurementKey } from '@domain/listings/rules';
import { Badge } from '@web/components/ui';
import { cn } from '@web/lib/cn';
import type { ListingItemDto } from '@web/lib/api';

/** Measurements and declared defects. Size, condition and colour sit under the title. The page links here with #measurements. */
export function ListingMeasurements({ item, className = '' }: { item: ListingItemDto; className?: string }) {
  const measurementEntries = Object.entries(item.measurements).filter(
    ([, value]) => typeof value === 'number' && value > 0,
  ) as [MeasurementKey, number][];

  return (
    <section id="measurements" aria-labelledby="measurements-title" className={cn('scroll-mt-24 space-y-4', className)}>
      <h2 id="measurements-title" className="text-heading font-bold text-ink">
        {measurementEntries.length > 0 ? 'القياسات والحالة' : 'الحالة والعيوب'}
      </h2>

      {measurementEntries.length > 0 && (
        <table className="w-full border-collapse text-body">
          <thead className="sr-only">
            <tr>
              <th>القياس</th>
              <th>القيمة</th>
            </tr>
          </thead>
          <tbody>
            {measurementEntries.map(([key, value]) => {
              const meta = MEASUREMENT_META[key];
              return (
                <tr key={key} className="border-b border-line">
                  <td className="py-3 text-ink-muted">{meta?.labelAr ?? key}</td>
                  <td className="py-3 text-end font-semibold text-ink">
                    <bdi dir="ltr" className="tabular-nums">{value}</bdi>
                    {meta?.unit === 'size' ? '' : ' سم'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <DeclaredDefects item={item} />
    </section>
  );
}

function DeclaredDefects({ item }: { item: ListingItemDto }) {
  return (
    <div className="space-y-2">
      <h3 className="text-subhead font-semibold text-ink">العيوب</h3>
      {item.noKnownDefects ? (
        <p className="text-body text-brand">لم يذكر البائع وجود عيوب.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {item.defects.map((code) => (
              <Badge key={code} tone="accent">{DEFECT_LABELS_AR[code] ?? code}</Badge>
            ))}
          </div>
          {item.defectDetails && <p className="text-caption text-ink-muted">{item.defectDetails}</p>}
        </>
      )}
    </div>
  );
}
