import { useState, type FormEvent } from 'react';
import { MEASUREMENT_META, type MeasurementKey } from '@domain/listings/rules';
import { ErrorBanner } from '@web/components/admin/Banners';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { PhotoDropzone, type UploadedPhoto } from '@web/components/listings/create/PhotoDropzone';
import { Button, Field, Input } from '@web/components/ui';
import { recordManagedIntake } from '@web/lib/api';
import { parsePositiveArabicDecimal } from '@web/lib/formatters';

/** Inline staff step to attach missing photos and required cm measurements before activating a managed listing. */
export function ManagedIntakeForm({
  listingId,
  existingPhotoCount,
  missingMeasurements,
  onCancel,
  onDone,
}: {
  listingId: string;
  existingPhotoCount: number;
  missingMeasurements: readonly string[];
  onCancel: () => void;
  onDone?: () => void;
}) {
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const intake = useStaffAction(() => {
    const measurements: Record<string, number> = {};
    for (const key of missingMeasurements) {
      const n = parsePositiveArabicDecimal(values[key] ?? '');
      if (n !== null) measurements[key] = n;
    }
    return recordManagedIntake(listingId, {
      ...(photos.length > 0 ? { photoIds: photos.map((p) => p.photoId) } : {}),
      ...(Object.keys(measurements).length > 0 ? { measurements } : {}),
    }).then((res) => {
      onDone?.();
      return res;
    });
  });

  const needsPhoto = existingPhotoCount + photos.length < 1;
  const missingAnyMeasurement = missingMeasurements.some((key) => parsePositiveArabicDecimal(values[key] ?? '') === null);
  const hasInvalidMeasurement = missingMeasurements.some((key) => {
    const raw = (values[key] ?? '').trim();
    return raw.length > 0 && parsePositiveArabicDecimal(raw) === null;
  });
  const canSubmit = !intake.isPending && !needsPhoto && !missingAnyMeasurement;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (canSubmit) intake.mutate();
  };

  return (
    <form onSubmit={submit} className="w-full space-y-3 rounded-tile bg-sunken p-3">
      <p className="text-caption font-semibold text-ink">
        استكمال بيانات «خلّيها علينا» قبل النشر:
      </p>
      {existingPhotoCount < 1 && (
        <PhotoDropzone photos={photos} onChange={setPhotos} />
      )}
      {missingMeasurements.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {missingMeasurements.map((rawKey) => {
            const meta = MEASUREMENT_META[rawKey as MeasurementKey];
            return (
              <Field key={rawKey} label={meta?.labelAr ?? rawKey}>
                {(control) => (
                  <Input
                    {...control}
                    inputMode="decimal"
                    required
                    value={values[rawKey] ?? ''}
                    onChange={(e) => setValues((prev) => ({ ...prev, [rawKey]: e.target.value }))}
                  />
                )}
              </Field>
            );
          })}
        </div>
      )}
      {hasInvalidMeasurement && (
        <p className="text-caption text-danger" role="alert">أدخل أرقاماً موجبة صحيحة للقياسات بالسنتيمتر.</p>
      )}
      <ErrorBanner message={intake.error?.message} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!canSubmit}>
          {intake.isPending ? 'جارٍ التفعيل...' : 'حفظ وتفعيل الإعلان'}
        </Button>
        <Button type="button" variant="secondary" size="sm" disabled={intake.isPending} onClick={onCancel}>
          إلغاء
        </Button>
      </div>
    </form>
  );
}
