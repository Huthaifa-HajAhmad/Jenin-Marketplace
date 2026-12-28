import { EyeOff } from 'lucide-react';
import { BUYER_RELIABILITY_LABELS_AR, type BuyerReliabilityTag } from '@domain/reviews/rules';
import type { ReviewFormChange, ReviewFormState } from '@web/components/reviews/use-review-actions';
import { Field, Select, Textarea } from '@web/components/ui';

const RATING_OPTIONS = [5, 4, 3, 2, 1] as const;

type FormProps = { form: ReviewFormState; onFormChange: ReviewFormChange };

type RatingKey = 'overallRating' | 'accuracyRating' | 'conditionRating' | 'communicationRating' | 'preparationRating';

function RatingField({ label, ratingKey, form, onFormChange }: FormProps & { label: string; ratingKey: RatingKey }) {
  return (
    <Field label={label}>
      {(control) => (
        <Select {...control} value={form[ratingKey]} onChange={(e) => onFormChange(ratingKey, Number(e.target.value))}>
          <option value={0} disabled>اختر التقييم...</option>
          {RATING_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n} / 5
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

const BUYER_RATINGS: ReadonlyArray<{ label: string; key: RatingKey }> = [
  { label: 'التجربة العامة', key: 'overallRating' },
  { label: 'دقة الوصف', key: 'accuracyRating' },
  { label: 'حالة القطعة', key: 'conditionRating' },
  { label: 'التواصل', key: 'communicationRating' },
  { label: 'التجهيز والالتزام', key: 'preparationRating' },
];

/** The buyer rates the seller on five points and may add a public comment. */
export function BuyerReviewFields({ form, onFormChange }: FormProps) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {BUYER_RATINGS.map((field) => (
          <RatingField key={field.key} label={field.label} ratingKey={field.key} form={form} onFormChange={onFormChange} />
        ))}
      </div>
      <Field label="تعليق عام عن تجربة الشراء (اختياري)">
        {(control) => (
          <Textarea
            {...control}
            rows={3}
            value={form.commentAr}
            onChange={(e) => onFormChange('commentAr', e.target.value)}
            placeholder="مثال: القطعة مطابقة للقياسات والوصف ونظيفة جداً."
          />
        )}
      </Field>
    </>
  );
}

/** The seller rates the buyer privately: an overall score, how reliable they were, and a private note. */
export function SellerReviewFields({ form, onFormChange }: FormProps) {
  return (
    <>
      <div className="flex items-center gap-2 rounded-tile bg-brand-soft p-3 text-caption text-brand">
        <EyeOff className="size-4 shrink-0" aria-hidden="true" />
        <span>تقييم المشتري محفوظ داخلياً ولا يؤثر الإرجاع المبرّر على التزام المشتري.</span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <RatingField label="التقييم العام الداخلي للمشتري" ratingKey="overallRating" form={form} onFormChange={onFormChange} />
        <Field label="تقييم التزام المشتري">
          {(control) => (
            <Select
              {...control}
              value={form.buyerReliabilityTag}
              onChange={(e) => onFormChange('buyerReliabilityTag', e.target.value as BuyerReliabilityTag)}
            >
              {(Object.keys(BUYER_RELIABILITY_LABELS_AR) as BuyerReliabilityTag[]).map((tag) => (
                <option key={tag} value={tag}>
                  {BUYER_RELIABILITY_LABELS_AR[tag]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="ملاحظة داخلية خاصة (اختيارية)">
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            value={form.subjectiveNoteAr}
            onChange={(e) => onFormChange('subjectiveNoteAr', e.target.value)}
            placeholder="مثال: حضر المشتري في الموعد المحدد دون تأخير."
          />
        )}
      </Field>
    </>
  );
}
