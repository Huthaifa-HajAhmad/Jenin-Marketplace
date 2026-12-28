import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ConditionGrade, DefectCode, MeasurementKey } from '@domain/listings/rules';
import { normalizeDigits, parsePositiveArabicDecimal, parseShekelsToAgorot } from '@shared/arabic/normalize';
import { updateSellerListing, type ListingItemDto, type SellerOwnListingDto } from '@web/lib/api';
import { invalidateAfterListingMutation } from '@web/lib/query-keys';

type Variant = NonNullable<SellerOwnListingDto['variants']>[number];

interface EditValues {
  title: string;
  description: string;
  price: string;
  originalPrice: string;
  stock: string;
  condition: ConditionGrade;
  noKnownDefects: boolean;
  defects: DefectCode[];
  measurements: Partial<Record<MeasurementKey, string>>;
}

const shekelsText = (agorot: number | null) => (agorot === null ? '' : String(agorot / 100));

function initialMeasurements(raw: Partial<Record<MeasurementKey, number>> | undefined) {
  const out: Partial<Record<MeasurementKey, string>> = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (v !== undefined) out[k as MeasurementKey] = String(v);
  }
  return out;
}

function parseMeasurements(raw: Partial<Record<MeasurementKey, string>>) {
  const out: Partial<Record<MeasurementKey, number>> = {};
  for (const [k, v] of Object.entries(raw)) {
    const num = v ? parsePositiveArabicDecimal(v) : null;
    if (num !== null) out[k as MeasurementKey] = num;
  }
  return out;
}

function priceChanges(listing: SellerOwnListingDto, values: EditValues): Record<string, unknown> | null {
  const priceAgorot = parseShekelsToAgorot(values.price);
  if (priceAgorot === null || priceAgorot <= 0) return null;
  const changes: Record<string, unknown> = {};
  if (priceAgorot !== listing.priceAgorot) changes.priceAgorot = priceAgorot;
  const originalAgorot = parseShekelsToAgorot(values.originalPrice);
  const isShop = listing.sellerChannel === 'merchant';
  if (isShop && originalAgorot !== null && originalAgorot !== listing.regularPriceAgorot) changes.originalPriceAgorot = originalAgorot;
  return changes;
}

function sameSortedArray(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && [...a].sort().every((val, i) => val === [...b].sort()[i]);
}

function changedFields(
  listing: SellerOwnListingDto,
  detail: ListingItemDto,
  onlyVariant: Variant | undefined,
  values: EditValues,
): { payload: Record<string, unknown> } | { error: string } {
  const payload: Record<string, unknown> = {};
  if (values.title.trim() !== listing.titleAr) payload.titleAr = values.title.trim();
  if (values.description.trim() && values.description.trim() !== detail.descriptionAr) payload.descriptionAr = values.description.trim();
  if (values.condition !== detail.condition) payload.condition = values.condition;
  if (!values.noKnownDefects && values.defects.length === 0) {
    return { error: 'اختر نوع العيب عند اختيار وجود عيوب.' };
  }
  const nextDefects = values.noKnownDefects ? [] : values.defects;
  if (values.noKnownDefects !== detail.noKnownDefects || !sameSortedArray(nextDefects, detail.defects ?? [])) {
    payload.noKnownDefects = values.noKnownDefects;
    payload.defects = nextDefects;
  }
  const nextMeas = parseMeasurements(values.measurements);
  if (JSON.stringify(nextMeas) !== JSON.stringify(detail.measurements ?? {})) {
    payload.measurements = nextMeas;
  }
  if (listing.listingType === 'sale') {
    const prices = priceChanges(listing, values);
    if (!prices) return { error: 'أدخل سعراً أكبر من صفر.' };
    Object.assign(payload, prices);
  }
  const stockCount = Number.parseInt(normalizeDigits(values.stock), 10);
  if (onlyVariant && Number.isInteger(stockCount) && stockCount !== onlyVariant.physicalStock) payload.physicalStock = stockCount;
  return { payload };
}

/**
 * The edit form's values and its submit. Stock can only be edited when the listing
 * has a single size and colour. Closing without changes sends nothing.
 */
export function useListingEdit(listing: SellerOwnListingDto, detail: ListingItemDto, onClose: () => void) {
  const client = useQueryClient();
  const onlyVariant = listing.variants?.length === 1 ? listing.variants[0] : undefined;
  const [title, setTitle] = useState(listing.titleAr);
  const [description, setDescription] = useState(detail.descriptionAr);
  const [price, setPrice] = useState(shekelsText(listing.priceAgorot));
  const [originalPrice, setOriginalPrice] = useState(shekelsText(listing.regularPriceAgorot));
  const [stock, setStock] = useState(onlyVariant ? String(onlyVariant.physicalStock) : '');
  const [condition, setCondition] = useState<ConditionGrade>(detail.condition);
  const [noKnownDefects, setNoKnownDefects] = useState<boolean>(detail.noKnownDefects ?? true);
  const [defects, setDefects] = useState<DefectCode[]>(detail.defects ?? []);
  const [measurements, setMeasurements] = useState<Partial<Record<MeasurementKey, string>>>(() => initialMeasurements(detail.measurements));
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) => updateSellerListing(listing.id, payload),
    onSuccess: () => {
      onClose();
      return invalidateAfterListingMutation(client);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const res = changedFields(listing, detail, onlyVariant, {
      title, description, price, originalPrice, stock, condition, noKnownDefects, defects, measurements,
    });
    if ('error' in res) {
      setFormError(res.error);
      return;
    }
    setFormError(null);
    if (Object.keys(res.payload).length === 0) return onClose();
    save.mutate(res.payload);
  };

  const fields = {
    title, setTitle, description, setDescription, price, setPrice, originalPrice, setOriginalPrice,
    stock, setStock, condition, setCondition, noKnownDefects, setNoKnownDefects, defects, setDefects,
    measurements, setMeasurements,
  };
  const nextDefects = noKnownDefects ? [] : defects;
  const hasNewText =
    title.trim() !== listing.titleAr ||
    description.trim() !== detail.descriptionAr ||
    condition !== detail.condition ||
    noKnownDefects !== (detail.noKnownDefects ?? true) ||
    !sameSortedArray(nextDefects, detail.defects ?? []) ||
    JSON.stringify(parseMeasurements(measurements)) !== JSON.stringify(detail.measurements ?? {});
  return { fields, onlyVariant, priceError: formError, hasNewText, save, submit };
}
