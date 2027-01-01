import { CATEGORY_SPECS, DEFECT_CODES, DEFECT_LABELS_AR, MEASUREMENT_META } from '@domain/listings/rules';
import { measurementErrorKey, type DraftErrors } from '@web/components/listings/create/draft-errors';
import { isIncompleteVariant, type DraftPatch, type ListingDraft } from '@web/components/listings/create/listing-draft';
import { QuestionGroup } from '@web/components/listings/create/QuestionGroup';
import { Button, Field, Input, Segmented } from '@web/components/ui';

type FieldsProps = { draft: ListingDraft; patch: DraftPatch; errors: DraftErrors };

/** The chosen category's measurements: the required ones, or the extra ones that help a buyer. */
export function MeasurementFields({
  draft,
  patch,
  errors,
  isRequired = false,
  group = isRequired ? 'primary' : 'extra',
}: FieldsProps & { isRequired?: boolean; group?: 'primary' | 'extra' }) {
  if (!draft.category) return null;
  const spec = CATEGORY_SPECS[draft.category];
  const keys = group === 'primary' ? spec.requiredMeasurements : spec.optionalMeasurements;
  if (keys.length === 0) return null;

  return (
    <fieldset className="space-y-3 border-0 p-0">
      <legend className="text-heading font-semibold text-ink">{group === 'primary' ? 'القياسات بالسنتيمتر' : 'قياسات إضافية بالسنتيمتر'}</legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {keys.map((key) => {
          const meta = MEASUREMENT_META[key];
          return (
            <Field
              key={key}
              isRequired={isRequired}
              label={meta.labelAr}
              hint={meta.guideAr}
              error={errors[measurementErrorKey(key)]}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="decimal"
                  required={isRequired}
                  value={draft.measurements[key] ?? ''}
                  onChange={(e) => patch({ measurements: { ...draft.measurements, [key]: e.target.value } })}
                  placeholder={meta.unit === 'size' ? 'مثال: 42' : 'مثال: 52'}
                />
              )}
            </Field>
          );
        })}
      </div>
    </fieldset>
  );
}

const DEFECT_ANSWERS = [
  { value: 'none', label: 'لا توجد عيوب' },
  { value: 'some', label: 'يوجد عيوب' },
] as const;

type DefectAnswer = (typeof DEFECT_ANSWERS)[number]['value'];

function answerOf(noKnownDefects: ListingDraft['noKnownDefects']): DefectAnswer | null {
  if (noKnownDefects === null) return null;
  return noKnownDefects ? 'none' : 'some';
}

/** The seller must say whether the item has defects; "yes" opens the defect chips and a detail line. */
export function DefectFields({ draft, patch, errors }: FieldsProps) {
  return (
    <QuestionGroup legend="العيوب" isRequired error={errors.defects}>
      <Segmented<DefectAnswer>
        label="هل في القطعة عيوب؟"
        fullWidth
        options={DEFECT_ANSWERS}
        value={answerOf(draft.noKnownDefects)}
        onChange={(answer) => patch({ noKnownDefects: answer === 'none', defects: answer === 'none' ? [] : draft.defects })}
      />
      {draft.noKnownDefects === false && (
        <>
          <div role="group" aria-label="نوع العيب" data-invalid={errors.defects ? true : undefined} className="flex flex-wrap gap-1 rounded-tile bg-sunken p-1">
            {DEFECT_CODES.map((code) => {
              const checked = draft.defects.includes(code);
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => patch({ defects: checked ? draft.defects.filter((x) => x !== code) : [...draft.defects, code] })}
                  className={`h-10 rounded-control px-3.5 text-subhead transition-[background-color,box-shadow,color] duration-150 ${
                    checked ? 'bg-surface font-semibold text-ink shadow-segment' : 'font-medium text-ink-muted hover:text-ink'
                  }`}
                >
                  {DEFECT_LABELS_AR[code]}
                </button>
              );
            })}
          </div>
          <Field label="مكان العيب وتفاصيله">
            {(control) => (
              <Input {...control} value={draft.defectDetails} onChange={(e) => patch({ defectDetails: e.target.value })} placeholder="مثال: بقعة صغيرة على الكم الأيسر" />
            )}
          </Field>
        </>
      )}
    </QuestionGroup>
  );
}

/** Stock of the main size plus extra size/colour rows ("خيارات متقدمة" only). */
export function VariantRows({ draft, patch }: Omit<FieldsProps, 'errors'>) {
  const updateRow = (index: number, change: Partial<ListingDraft['extraVariants'][number]>) =>
    patch({ extraVariants: draft.extraVariants.map((row, i) => (i === index ? { ...row, ...change } : row)) });

  return (
    <fieldset className="space-y-3 border-0 p-0">
      <legend className="text-heading font-semibold text-ink">الكمية والمقاسات</legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="كمية المقاس الأساسي">
          {(control) => <Input {...control} inputMode="numeric" value={draft.primaryStock} onChange={(e) => patch({ primaryStock: e.target.value })} />}
        </Field>
      </div>
      {draft.extraVariants.map((row, index) => {
        const incomplete = isIncompleteVariant(row);
        return (
          <div key={index} className="space-y-1">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.5rem),1fr))] gap-2">
              <Input aria-label={`المقاس ${index + 2}`} aria-invalid={incomplete && !row.sizeLabel.trim() ? true : undefined} value={row.sizeLabel} onChange={(e) => updateRow(index, { sizeLabel: e.target.value })} placeholder="المقاس" />
              <Input aria-label={`اللون ${index + 2}`} aria-invalid={incomplete && !row.colorAr.trim() ? true : undefined} value={row.colorAr} onChange={(e) => updateRow(index, { colorAr: e.target.value })} placeholder="اللون" />
              <Input aria-label={`الكمية ${index + 2}`} inputMode="numeric" value={row.stock} onChange={(e) => updateRow(index, { stock: e.target.value })} placeholder="الكمية" />
              <Button
                variant="ghost"
                size="sm"
                aria-label={`حذف المقاس ${index + 2}`}
                onClick={() => patch({ extraVariants: draft.extraVariants.filter((_, i) => i !== index) })}
                className="justify-self-start text-danger!"
              >
                حذف
              </Button>
            </div>
            {incomplete && (
              <p role="alert" className="text-caption text-danger">
                أكمل المقاس واللون أو احذف هذا السطر.
              </p>
            )}
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        onClick={() => patch({ extraVariants: [...draft.extraVariants, { sizeLabel: '', colorAr: draft.colorAr, stock: '1' }] })}
      >
        إضافة مقاس آخر
      </Button>
    </fieldset>
  );
}
