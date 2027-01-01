import {
  ALLOWED_CATEGORIES,
  CATEGORY_SPECS,
  CONDITION_GRADES,
  CONDITION_META,
  SIZE_TYPES,
  SIZE_TYPE_LABELS_AR,
  type AllowedCategory,
  type ConditionGrade,
  type SizeType,
} from '@domain/listings/rules';
import type { DraftErrors } from '@web/components/listings/create/draft-errors';
import type { DraftPatch, ListingDraft } from '@web/components/listings/create/listing-draft';
import { Field, Input, Select, Textarea } from '@web/components/ui';

type FieldsProps = { draft: ListingDraft; patch: DraftPatch; errors: DraftErrors };

/** Category and condition. Changing the category clears the measurements, because each category asks for different ones. */
export function CategoryAndCondition({ draft, patch, errors }: FieldsProps) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field isRequired label="التصنيف" error={errors.category}>
          {(control) => (
            <Select {...control} required value={draft.category} onChange={(e) => patch({ category: e.target.value as AllowedCategory, measurements: {} })}>
              <option value="" disabled>اختر التصنيف</option>
              {ALLOWED_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_SPECS[c].labelAr}</option>)}
            </Select>
          )}
        </Field>
        <Field isRequired label="الحالة" hint={draft.condition && CONDITION_META[draft.condition].descriptionAr} error={errors.condition}>
          {(control) => (
            <Select {...control} required value={draft.condition} onChange={(e) => patch({ condition: e.target.value as ConditionGrade })}>
              <option value="" disabled>اختر الحالة</option>
              {CONDITION_GRADES.map((g) => <option key={g} value={g}>{CONDITION_META[g].ar}</option>)}
            </Select>
          )}
        </Field>
      </div>

      {draft.category === 'socks_sealed' && (
        <div className="space-y-1.5">
          <label className="flex min-h-14 items-center gap-3 rounded-tile bg-brand-soft px-4 py-3 text-subhead text-ink">
          <input type="checkbox" aria-invalid={errors.sealed ? true : undefined} aria-describedby={errors.sealed ? 'sealed-error' : undefined} checked={draft.isSealed} onChange={(e) => patch({ isSealed: e.target.checked })} className="size-5 shrink-0 accent-brand" />
          القطعة جديدة مع التاغ ومغلّفة بالكامل
        </label>
        {errors.sealed && <p id="sealed-error" className="text-caption font-medium text-danger">{errors.sealed}</p>}
        </div>
      )}
    </>
  );
}

export function TitleAndDescription({ draft, patch, errors }: FieldsProps) {
  return (
    <>
      <Field isRequired label="عنوان القطعة" error={errors.titleAr}>
        {(control) => <Input {...control} required value={draft.titleAr} onChange={(e) => patch({ titleAr: e.target.value })} placeholder="مثال: جاكيت صوف شتوي" />}
      </Field>
      <Field isRequired label="الوصف" error={errors.descriptionAr}>
        {(control) => (
          <Textarea {...control} rows={3} required value={draft.descriptionAr} onChange={(e) => patch({ descriptionAr: e.target.value })} placeholder="القماش، كم مرة لُبست، وأي تفصيل يهم المشتري" />
        )}
      </Field>
    </>
  );
}

export function ColorAndSize({ draft, patch, errors }: FieldsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <Field isRequired label="اللون" error={errors.colorAr}>
        {(control) => <Input {...control} required value={draft.colorAr} onChange={(e) => patch({ colorAr: e.target.value })} placeholder="مثال: أسود" />}
      </Field>
      <Field isRequired label="المقاس" error={errors.sizeLabel}>
        {(control) => <Input {...control} required value={draft.sizeLabel} onChange={(e) => patch({ sizeLabel: e.target.value })} placeholder="مثال: M أو 40" />}
      </Field>
      <Field label="نظام المقاس">
        {(control) => (
          <Select {...control} value={draft.sizeType} onChange={(e) => patch({ sizeType: e.target.value as SizeType })}>
            {SIZE_TYPES.map((st) => <option key={st} value={st}>{SIZE_TYPE_LABELS_AR[st]}</option>)}
          </Select>
        )}
      </Field>
    </div>
  );
}

export function BrandField({ draft, patch }: Omit<FieldsProps, 'errors'>) {
  return (
    <Field label="العلامة التجارية">
      {(control) => <Input {...control} value={draft.brand} onChange={(e) => patch({ brand: e.target.value })} placeholder="مثال: محلي أو Zara" />}
    </Field>
  );
}
