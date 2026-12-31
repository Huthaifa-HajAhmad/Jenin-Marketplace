import { useId, type ReactNode } from 'react';
import { PlusCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { EditorMode } from '@domain/listings/rules';
import { DeliveryOptionCards } from '@web/components/listings/create/DeliveryOptionCards';
import { DefectFields, MeasurementFields, VariantRows } from '@web/components/listings/create/GarmentDetailFields';
import { BrandField, CategoryAndCondition, ColorAndSize, TitleAndDescription } from '@web/components/listings/create/GarmentBasicsFields';
import { ListingTypeFields } from '@web/components/listings/create/ListingTypeFields';
import { PhotoDropzone } from '@web/components/listings/create/PhotoDropzone';
import { EstimatedValueField, NegotiationFields, PricingFields } from '@web/components/listings/create/PricingFields';
import type { DraftErrors } from '@web/components/listings/create/draft-errors';
import type { DraftPatch, ListingDraft } from '@web/components/listings/create/listing-draft';
import { PublishButton } from '@web/components/listings/create/PublishButton';
import { TownField } from '@web/components/listings/create/TownField';
import type { CreateListingForm as FormState } from '@web/components/listings/create/use-create-listing';
import { Notice } from '@web/components/listings/Notice';
import { Button, Card, Disclosure, PageTitle, Segmented } from '@web/components/ui';

type FieldsProps = { draft: ListingDraft; patch: DraftPatch; errors: DraftErrors };

const EDITOR_MODES = [
  { value: 'simple', label: 'خيارات أساسية' },
  { value: 'advanced', label: 'خيارات متقدمة' },
] as const;

/** One section of the listing form, separated by a divider only when preceded by other content. */
function FormSection({ title, note, action, children }: { title: string; note: ReactNode; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-group border-t border-line pt-cluster first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-group">
        <div className="space-y-tight">
          <h2 id={id} className="text-heading font-bold text-ink">{title}</h2>
          <p className="text-caption text-ink-muted">{note}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Questions a listing can be published without. "خيارات متقدمة" adds the less common ones. */
function OptionalQuestions({ isSale, ...fields }: FieldsProps & { isSale: boolean }) {
  const { draft, patch, errors } = fields;
  const isAdvanced = draft.editorMode === 'advanced';
  return (
    <FormSection
      title="اختياري"
      note="تفاصيل تساعد المشتري، ويمكنك تركها فارغة."
      action={<Segmented<EditorMode> label="مستوى التفاصيل" options={EDITOR_MODES} value={draft.editorMode} onChange={(editorMode) => patch({ editorMode })} />}
    >
      <BrandField draft={draft} patch={patch} />
      {isSale && draft.serviceMode === 'managed' && <EstimatedValueField draft={draft} patch={patch} error={errors.estimatedValue} />}
      {isSale && draft.serviceMode === 'managed' && <MeasurementFields {...fields} isRequired={false} group="primary" />}
      {isSale && <NegotiationFields draft={draft} patch={patch} />}
      {isAdvanced && <MeasurementFields {...fields} />}
      {isAdvanced && <VariantRows draft={draft} patch={patch} />}
    </FormSection>
  );
}

/** The new-listing form split into 3 calm cards: type/photos, details, and price/delivery. */
export function CreateListingForm({ form, isShop }: { form: FormState; isShop: boolean }) {
  const { draft, patch, submit, errors } = form;
  const fields = { draft, patch, errors };
  const isManaged = form.isSale && draft.serviceMode === 'managed';
  const hasOptionalErrors = Boolean(errors.estimatedValue || errors.variants);
  const openOptional = draft.editorMode === 'advanced' || hasOptionalErrors;

  return (
    <form noValidate onSubmit={form.handleSubmit} className="max-lg:[&_:is(input,select,textarea,button)]:scroll-my-40 space-y-cluster lg:col-span-8">
      <Card className="space-y-cluster">
        <div className="flex flex-wrap items-center justify-between gap-related">
          <PageTitle icon={PlusCircle}>إضافة قطعة جديدة</PageTitle>
          <Link to="/my-listings" className="inline-flex min-h-11 items-center text-subhead font-semibold text-brand underline underline-offset-4">إعلاناتي</Link>
        </div>
        {form.isRestored && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-related rounded-tile bg-sunken py-tight ps-card-pad pe-tight text-caption text-ink">
            رجّعنا ما كتبته سابقاً.
            <Button variant="ghost" size="sm" onClick={form.startOver}>ابدأ من جديد</Button>
          </div>
        )}
        <FormSection title="نوع العرض والصور" note={<>كل سؤال بجانبه <span className="font-bold text-danger">*</span> يحتاج إجابة.</>}>
          <ListingTypeFields draft={draft} patch={patch} isShop={isShop} />
          {!isShop && form.isSale && (
            <p className="text-caption text-ink-muted">
              تملك محلاً تجارياً؟{' '}
              <Link to="/my-listings?applyMerchant=1" className="font-semibold text-ink underline underline-offset-4">
                قدّم طلب توثيق محل
              </Link>
            </p>
          )}
          <PhotoDropzone photos={form.photos} error={errors.photos} onChange={form.setPhotos} optional={isManaged} />
        </FormSection>
      </Card>

      <Card className="space-y-cluster">
        <FormSection title="تفاصيل القطعة" note="اكتب وصفاً واضحاً وحالة القطعة لمساعدة المشتري.">
          <CategoryAndCondition {...fields} />
          <TitleAndDescription {...fields} />
          <ColorAndSize {...fields} />
          {!isManaged && <MeasurementFields {...fields} isRequired />}
          <DefectFields {...fields} />
        </FormSection>
      </Card>

      <Card className="space-y-cluster">
        <FormSection title="السعر والتسليم" note="حدد السعر وكيف يستلم المشتري القطعة.">
          {form.isSale && <PricingFields {...fields} onPriceTouched={form.markPriceTouched} />}
          <TownField key={form.resets} area={draft.area} error={errors.area} onChange={(area) => patch({ area })} />
          <DeliveryOptionCards value={draft.fulfillmentOptions} error={errors.fulfillment} onChange={(fulfillmentOptions) => patch({ fulfillmentOptions })} />
        </FormSection>

        <Disclosure label="خيارات إضافية ومتقدمة" defaultOpen={openOptional}>
          <OptionalQuestions {...fields} isSale={form.isSale} />
        </Disclosure>

        {form.submitError && <Notice tone="error">{form.submitError}</Notice>}

        <PublishButton hasErrors={form.needsAnswers} isPending={submit.isPending} />
      </Card>
    </form>
  );
}
