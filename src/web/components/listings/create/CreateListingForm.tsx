import type { EditorMode } from '@domain/listings/rules';
import { DeliveryOptionCards } from '@web/components/listings/create/DeliveryOptionCards';
import { DefectFields, MeasurementFields, VariantRows } from '@web/components/listings/create/GarmentDetailFields';
import { BrandAndArea, CategoryAndCondition, ColorAndSize, TitleAndDescription } from '@web/components/listings/create/GarmentBasicsFields';
import { ListingTypeFields } from '@web/components/listings/create/ListingTypeFields';
import { PhotoDropzone } from '@web/components/listings/create/PhotoDropzone';
import { PricingFields } from '@web/components/listings/create/PricingFields';
import { PublishButton } from '@web/components/listings/create/PublishButton';
import type { CreateListingForm as FormState } from '@web/components/listings/create/use-create-listing';
import { Notice } from '@web/components/listings/Notice';
import { Button, Segmented } from '@web/components/ui';

const EDITOR_MODES = [
  { value: 'simple', label: 'نشر سريع' },
  { value: 'advanced', label: 'خيارات متقدمة' },
] as const;

/** The new-listing form, top to bottom: photos, type, garment details, price, delivery, publish. */
export function CreateListingForm({ form, isShop }: { form: FormState; isShop: boolean }) {
  const { draft, patch, submit, errors } = form;
  const fields = { draft, patch, errors };

  return (
    <form noValidate onSubmit={form.handleSubmit} className="max-lg:[&_:is(input,select,textarea,button)]:scroll-my-40 space-y-6 rounded-card bg-surface p-5 shadow-card sm:p-6 lg:col-span-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-title font-bold text-ink">إضافة قطعة جديدة</h1>
        <Segmented<EditorMode> label="مستوى التفاصيل" options={EDITOR_MODES} value={draft.editorMode} onChange={(editorMode) => patch({ editorMode })} />
      </div>

      {form.isRestored && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-sunken py-1 ps-4 pe-1 text-caption text-ink">
          رجّعنا ما كتبته سابقاً.
          <Button variant="ghost" size="sm" onClick={form.startOver}>ابدأ من جديد</Button>
        </div>
      )}

      <PhotoDropzone photos={form.photos} error={errors.photos} onChange={form.setPhotos} />

      <ListingTypeFields draft={draft} patch={patch} isShop={isShop} />

      <CategoryAndCondition {...fields} />
      <TitleAndDescription {...fields} />
      <ColorAndSize {...fields} />

      {draft.editorMode === 'advanced' && <VariantRows draft={draft} patch={patch} />}
      <MeasurementFields {...fields} />
      <DefectFields {...fields} />

      {form.isSale && <PricingFields draft={draft} patch={patch} errors={errors} onPriceTouched={form.markPriceTouched} />}

      <BrandAndArea key={form.resets} {...fields} />

      <DeliveryOptionCards value={draft.fulfillmentOptions} error={errors.fulfillment} onChange={(fulfillmentOptions) => patch({ fulfillmentOptions })} />

      {form.submitError && <Notice tone="error">{form.submitError}</Notice>}

      <PublishButton hasErrors={Object.values(errors).some(Boolean)} isPending={submit.isPending} />
    </form>
  );
}
