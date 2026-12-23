import type { FormEvent } from 'react';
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
import { Segmented } from '@web/components/ui';

const EDITOR_MODES = [
  { value: 'simple', label: 'نشر سريع' },
  { value: 'advanced', label: 'خيارات متقدمة' },
] as const;

/** The new-listing form, top to bottom: photos, type, garment details, price, delivery, publish. */
export function CreateListingForm({ form, isShop }: { form: FormState; isShop: boolean }) {
  const { draft, patch, submit } = form;
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 rounded-card bg-surface p-5 shadow-card sm:p-6 lg:col-span-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-title font-bold text-ink">إضافة قطعة جديدة</h1>
        <Segmented<EditorMode> label="مستوى التفاصيل" options={EDITOR_MODES} value={draft.editorMode} onChange={(editorMode) => patch({ editorMode })} />
      </div>

      <PhotoDropzone photos={form.photos} onChange={form.setPhotos} />

      <ListingTypeFields draft={draft} patch={patch} isShop={isShop} />

      <CategoryAndCondition draft={draft} patch={patch} />
      <TitleAndDescription draft={draft} patch={patch} />
      <ColorAndSize draft={draft} patch={patch} />

      {draft.editorMode === 'advanced' && <VariantRows draft={draft} patch={patch} />}
      <MeasurementFields draft={draft} patch={patch} />
      <DefectFields draft={draft} patch={patch} />

      {form.isSale && <PricingFields draft={draft} patch={patch} priceError={form.priceError} onPriceTouched={form.markPriceTouched} />}

      <BrandAndArea draft={draft} patch={patch} />

      <DeliveryOptionCards value={draft.fulfillmentOptions} onChange={(fulfillmentOptions) => patch({ fulfillmentOptions })} />

      {form.submitError && <Notice tone="error">{form.submitError}</Notice>}

      <PublishButton draft={draft} needsPhoto={form.photos.length === 0} isPending={submit.isPending} />
    </form>
  );
}
