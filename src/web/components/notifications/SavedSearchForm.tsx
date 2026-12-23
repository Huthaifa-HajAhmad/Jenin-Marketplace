import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS } from '@domain/listings/rules';
import { OTHER_TOWN, TOWNS } from '@web/components/auth/towns';
import type { SavedSearches, SavedSearchForm as Draft } from '@web/components/notifications/use-saved-searches';
import { Button, Field, Input, Select } from '@web/components/ui';

function SearchTextFields({ draft }: { draft: Draft }) {
  return (
    <>
      <Field label="كلمات البحث">
        {(control) => (
          <Input
            {...control}
            type="text"
            value={draft.queryText}
            onChange={(e) => draft.setQueryText(e.target.value)}
            placeholder="مثال: جاكيت شتوي، بنطلون جينز..."
          />
        )}
      </Field>
      <Field label="اسم مختصر للبحث">
        {(control) => (
          <Input {...control} type="text" value={draft.labelAr} onChange={(e) => draft.setLabelAr(e.target.value)} placeholder="مثال: جاكيتات مقاس L" />
        )}
      </Field>
    </>
  );
}

function FilterFields({ draft }: { draft: Draft }) {
  return (
    <>
      <Field label="التصنيف">
        {(control) => (
          <Select {...control} value={draft.category} onChange={(e) => draft.setCategory(e.target.value)}>
            <option value="all">جميع التصنيفات</option>
            {ALLOWED_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_SPECS[cat].labelAr}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="المنطقة">
          {(control) => (
            <Select {...control} value={draft.townSelectValue} onChange={(e) => draft.selectTown(e.target.value)}>
              <option value="">كل المناطق</option>
              {TOWNS.map((town) => (
                <option key={town} value={town}>
                  {town}
                </option>
              ))}
              <option value={OTHER_TOWN}>{OTHER_TOWN}</option>
            </Select>
          )}
        </Field>
        <Field label={<>السعر الأقصى (<bdi dir="ltr">₪</bdi>)</>}>
          {(control) => (
            <Input
              {...control}
              type="text"
              dir="ltr"
              inputMode="decimal"
              value={draft.maxPriceInput}
              onChange={(e) => draft.setMaxPriceInput(e.target.value)}
              placeholder="150"
            />
          )}
        </Field>
        {draft.townSelectValue === OTHER_TOWN && (
          <Field label="اسم المنطقة" className="col-span-2">
            {(control) => (
              <Input
                {...control}
                type="text"
                value={draft.area}
                onChange={(e) => draft.setArea(e.target.value)}
                placeholder="اكتب اسم البلدة أو القرية"
              />
            )}
          </Field>
        )}
      </div>
    </>
  );
}

/** Saves a search so new matching items show up as notifications. */
export function SavedSearchForm({ searches }: { searches: SavedSearches }) {
  const { draft, create, feedback } = searches;
  return (
    <form
      className="grid gap-3.5 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate();
      }}
    >
      <SearchTextFields draft={draft} />
      <FilterFields draft={draft} />
      <div className="sm:col-span-2 flex flex-col gap-2.5 sm:items-start">
        <Button type="submit" disabled={create.isPending} fullWidthOnMobile>
          {create.isPending ? 'جارٍ الحفظ...' : 'حفظ البحث للتنبيهات'}
        </Button>
        {feedback.notice && (
          <div role="status" className="flex items-center gap-2 rounded-control bg-brand-soft px-3 py-2 text-caption font-medium text-brand">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            <span>{feedback.notice}</span>
          </div>
        )}
        {feedback.errorMsg && (
          <div role="alert" className="flex items-center gap-2 rounded-control bg-danger-soft px-3 py-2 text-caption font-medium text-danger">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            <span>{feedback.errorMsg}</span>
          </div>
        )}
      </div>
    </form>
  );
}
