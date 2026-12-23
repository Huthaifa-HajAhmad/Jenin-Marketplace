import { OWNER_HOUR_CATEGORIES, OWNER_HOUR_CATEGORY_LABELS_AR, type OwnerHourCategory } from '@domain/reports/types';
import { InlineError } from '@web/components/InlineMessages';
import { useOwnerHourForm, type OwnerHourForm as FormState, type OwnerHourPayload } from '@web/components/reports/use-owner-hour-form';
import { Button, Field, Input, Select } from '@web/components/ui';

function WorkFields({ form }: { form: FormState }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="تاريخ العمل">
        {(control) => (
          <Input {...control} type="date" dir="ltr" required value={form.workDate} onChange={(e) => form.setWorkDate(e.target.value)} />
        )}
      </Field>

      <Field label="نوع النشاط">
        {(control) => (
          <Select {...control} value={form.category} onChange={(e) => form.setCategory(e.target.value as OwnerHourCategory)}>
            {OWNER_HOUR_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {OWNER_HOUR_CATEGORY_LABELS_AR[cat]}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="المدة (بالدقائق)">
        {(control) => (
          <Input
            {...control}
            type="text" dir="ltr" inputMode="numeric" required
            value={form.durationMinutes}
            onChange={(e) => form.setDurationMinutes(e.target.value)}
          />
        )}
      </Field>

      <Field label={<>المصاريف التشغيلية (<bdi dir="ltr">₪</bdi>)</>}>
        {(control) => (
          <Input
            {...control}
            type="text"
            dir="ltr"
            inputMode="decimal"
            value={form.expenseShekels}
            onChange={(e) => form.setExpenseShekels(e.target.value)}
            placeholder="0"
          />
        )}
      </Field>
    </div>
  );
}

/** Records the owner's working time and expenses for one day. */
export function OwnerHourForm({
  isSubmitting,
  onCreateEntry,
}: {
  isSubmitting: boolean;
  onCreateEntry: (payload: OwnerHourPayload) => Promise<unknown>;
}) {
  const form = useOwnerHourForm(onCreateEntry);
  return (
    <form onSubmit={form.handleSubmit} className="space-y-4 border-t border-line pt-4">
      <h3 className="m-0 text-subhead font-bold text-ink">تسجيل ساعات عمل المالك والمصاريف</h3>
      {form.formError && <InlineError>{form.formError}</InlineError>}
      <WorkFields form={form} />
      <div className="grid grid-cols-1 gap-3">
        <Field label="ملاحظة تشغيلية (اختياري)">
          {(control) => (
            <Input
              {...control}
              type="text"
              placeholder="مثال: فحص 4 قطع وتصوير «خلّيها علينا»"
              value={form.notesAr}
              onChange={(e) => form.setNotesAr(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" disabled={isSubmitting} fullWidthOnMobile className="sm:justify-self-start">
          {isSubmitting ? 'جارٍ الحفظ...' : 'تسجيل الساعات'}
        </Button>
      </div>
    </form>
  );
}
