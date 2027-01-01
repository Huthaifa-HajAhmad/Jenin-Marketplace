import { CATEGORY_SPECS, MEASUREMENT_META } from '@domain/listings/rules';
import { calculateProceeds, validateMerchantDiscount } from '@domain/pricing/fees';
import { draftAmounts, isIncompleteVariant, parseMeasurements, type ListingDraft } from '@web/components/listings/create/listing-draft';

/** One short Arabic message per question that still needs an answer, keyed by the question. */
export type DraftErrors = Partial<Record<string, string>>;

export const measurementErrorKey = (key: string) => `measurement-${key}`;

function garmentErrors(draft: ListingDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.category) errors.category = 'اختر التصنيف.';
  if (!draft.condition) errors.condition = 'اختر حالة القطعة.';
  if (draft.category === 'socks_sealed') {
    if (draft.condition && draft.condition !== 'new_with_tags') errors.condition = 'هذا التصنيف يقبل الجديد مع التاغ فقط.';
    if (!draft.isSealed) errors.sealed = 'أكّد أن القطعة جديدة ومغلّفة.';
  }
  if (draft.titleAr.trim().length < 3) errors.titleAr = 'اكتب عنواناً من 3 أحرف على الأقل.';
  if (draft.descriptionAr.trim().length < 5) errors.descriptionAr = 'اكتب وصفاً من 5 أحرف على الأقل.';
  if (draft.colorAr.trim().length < 2) errors.colorAr = 'اكتب اللون.';
  if (!draft.sizeLabel.trim()) errors.sizeLabel = 'اكتب المقاس.';
  if (draft.area.trim().length < 2) errors.area = 'اكتب اسم البلدة.';
  return errors;
}

function detailErrors(draft: ListingDraft): DraftErrors {
  const errors: DraftErrors = {};
  const isManaged = draft.listingType === 'sale' && draft.serviceMode === 'managed';
  if (!isManaged && draft.category) {
    const measured = parseMeasurements(draft.measurements);
    for (const key of CATEGORY_SPECS[draft.category].requiredMeasurements) {
      if (!measured[key]) errors[measurementErrorKey(key)] = `اكتب ${MEASUREMENT_META[key].labelAr}.`;
    }
  }
  if (draft.noKnownDefects === null) errors.defects = 'اختر إن كان في القطعة عيوب.';
  if (draft.noKnownDefects === false && draft.defects.length === 0) errors.defects = 'اختر نوع العيب.';
  if (draft.editorMode === 'advanced' && draft.extraVariants.some(isIncompleteVariant)) {
    errors.variants = 'أكمل المقاس واللون أو احذف السطر الناقص.';
  }
  if (draft.fulfillmentOptions.length === 0) errors.fulfillment = 'اختر طريقة تسليم واحدة على الأقل.';
  return errors;
}

function priceErrors(draft: ListingDraft): DraftErrors {
  if (draft.listingType === 'donation') return {};
  const { priceAgorot, regularAgorot, estimatedAgorot } = draftAmounts(draft);
  const errors: DraftErrors = {};
  const proceeds = calculateProceeds({
    listingType: 'sale',
    serviceMode: draft.serviceMode,
    salePriceAgorot: priceAgorot,
    estimatedValueAgorot: draft.serviceMode === 'managed' ? (estimatedAgorot ?? priceAgorot) : null,
  });
  if (!proceeds.valid) errors[priceAgorot > 0 ? 'estimatedValue' : 'price'] = proceeds.error;
  if (draft.sellerChannel !== 'merchant') return errors;
  if (!regularAgorot) return { ...errors, regularPrice: 'اكتب السعر الأصلي في المحل.' };
  const discount = validateMerchantDiscount(regularAgorot, priceAgorot);
  if (priceAgorot > 0 && !discount.valid) errors.price = discount.error;
  return errors;
}

/** Everything that stops this draft from being published. An empty object means it is ready. */
export function draftErrors(draft: ListingDraft, photoCount: number): DraftErrors {
  const isManaged = draft.listingType === 'sale' && draft.serviceMode === 'managed';
  return {
    ...(photoCount === 0 && !isManaged && { photos: 'أضف صورة واحدة على الأقل.' }),
    ...garmentErrors(draft),
    ...detailErrors(draft),
    ...priceErrors(draft),
  };
}

/**
 * Moves to the first question marked as invalid, in page order. The question is centred on
 * the screen, because the fixed bars at the top and bottom would cover it at the edges.
 */
export function focusFirstInvalid(form: HTMLElement) {
  const invalid = form.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]');
  // A follow-up question inside the group (the defect types) comes before the group's first button.
  const group = invalid?.querySelector('[data-invalid="true"]') ?? invalid;
  const control = invalid?.matches('[data-invalid]') ? group?.querySelector<HTMLElement>('input, button') : invalid;
  control?.focus({ preventScroll: true });
  control?.scrollIntoView?.({ block: 'center' });
}
