import { useQuery } from '@tanstack/react-query';
import {
  CATEGORY_SPECS,
  CONDITION_GRADES,
  CONDITION_META,
  DEFECT_CODES,
  DEFECT_LABELS_AR,
  MEASUREMENT_META,
  isAllowedCategory,
  type ConditionGrade,
} from '@domain/listings/rules';
import { Notice, errorText } from '@web/components/listings/Notice';
import { useListingEdit } from '@web/components/listings/mine/use-listing-edit';
import { Button, Field, Input, Select, Textarea } from '@web/components/ui';
import { fetchListingById, type ListingItemDto, type SellerOwnListingDto } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** Loads the full listing first, then shows the edit form. */
export function ListingEditPanel({ listing, onClose }: { listing: SellerOwnListingDto; onClose: () => void }) {
  const detail = useQuery({ queryKey: queryKeys.listing(listing.id), queryFn: () => fetchListingById(listing.id) });
  if (detail.isLoading) return <p className="text-caption text-ink-muted">جاري تحميل الإعلان...</p>;
  if (detail.isError || !detail.data?.listing) return <Notice tone="error">{errorText(detail.error) ?? 'تعذّر تحميل بيانات الإعلان.'}</Notice>;
  return <EditForm listing={listing} detail={detail.data.listing} onClose={onClose} />;
}

/**
 * Sends only the fields that changed (the server treats the request as a partial update).
 * A lower price notifies buyers who saved the item to their favourites.
 */
function EditForm({ listing, detail, onClose }: { listing: SellerOwnListingDto; detail: ListingItemDto; onClose: () => void }) {
  const { fields: f, onlyVariant, priceError, hasNewText, save, submit } = useListingEdit(listing, detail, onClose);
  const isSale = listing.listingType === 'sale';
  const isShop = listing.sellerChannel === 'merchant';
  const error = errorText(save.error);
  const reqMeasurements = isAllowedCategory(listing.category) ? CATEGORY_SPECS[listing.category].requiredMeasurements : [];

  return (
    <form onSubmit={submit} className="space-y-4 border-t border-line pt-4">
      <Field label="العنوان">{(control) => <Input {...control} value={f.title} onChange={(e) => f.setTitle(e.target.value)} />}</Field>
      <Field label="الوصف">{(control) => <Textarea {...control} rows={3} value={f.description} onChange={(e) => f.setDescription(e.target.value)} />}</Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="الحالة">
          {(control) => (
            <Select {...control} value={f.condition} onChange={(e) => f.setCondition(e.target.value as ConditionGrade)}>
              {CONDITION_GRADES.map((g) => <option key={g} value={g}>{CONDITION_META[g].ar}</option>)}
            </Select>
          )}
        </Field>
        <Field label="العيوب">
          {(control) => (
            <Select
              {...control}
              value={f.noKnownDefects ? 'none' : 'some'}
              onChange={(e) => {
                const none = e.target.value === 'none';
                f.setNoKnownDefects(none);
                if (none) f.setDefects([]);
              }}
            >
              <option value="none">لا توجد عيوب</option>
              <option value="some">يوجد عيوب</option>
            </Select>
          )}
        </Field>
      </div>
      {!f.noKnownDefects && (
        <div role="group" aria-label="تعديل العيوب" className="flex flex-wrap gap-1.5">
          {DEFECT_CODES.map((code) => {
            const active = f.defects.includes(code);
            return (
              <Button
                key={code}
                size="sm"
                variant={active ? 'primary' : 'secondary'}
                aria-pressed={active}
                onClick={() => f.setDefects(active ? f.defects.filter((d) => d !== code) : [...f.defects, code])}
              >
                {DEFECT_LABELS_AR[code]}
              </Button>
            );
          })}
        </div>
      )}
      {reqMeasurements.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {reqMeasurements.map((key) => (
            <Field key={key} label={MEASUREMENT_META[key].labelAr}>
              {(control) => (
                <Input
                  {...control}
                  inputMode="decimal"
                  value={f.measurements[key] ?? ''}
                  onChange={(e) => f.setMeasurements({ ...f.measurements, [key]: e.target.value })}
                />
              )}
            </Field>
          ))}
        </div>
      )}
      {hasNewText && listing.moderationStatus === 'active' && (
        <p role="status" className="text-caption text-ink-muted">قد تراجع الإدارة النص الجديد قبل أن يعود الإعلان للظهور.</p>
      )}
      {hasNewText && listing.isInspected && (
        <p role="status" className="text-caption font-medium text-accent">سيُلغى شعار الفحص حتى إعادة فحص القطعة.</p>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {isSale && (
          <Field label="السعر بالشيكل" error={priceError}>
            {(control) => <Input {...control} inputMode="decimal" value={f.price} onChange={(e) => f.setPrice(e.target.value)} />}
          </Field>
        )}
        {isSale && isShop && (
          <Field label="السعر الأصلي بالشيكل">
            {(control) => <Input {...control} inputMode="decimal" value={f.originalPrice} onChange={(e) => f.setOriginalPrice(e.target.value)} />}
          </Field>
        )}
        {onlyVariant && (
          <Field label="الكمية">
            {(control) => <Input {...control} inputMode="numeric" value={f.stock} onChange={(e) => f.setStock(e.target.value)} />}
          </Field>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Button type="submit" disabled={save.isPending}>{save.isPending ? 'جاري الحفظ...' : 'حفظ التعديلات'}</Button>
        <Button variant="secondary" onClick={onClose} disabled={save.isPending}>إلغاء</Button>
      </div>
    </form>
  );
}
