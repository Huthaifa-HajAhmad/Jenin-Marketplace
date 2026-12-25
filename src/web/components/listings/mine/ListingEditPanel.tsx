import { useQuery } from '@tanstack/react-query';
import { Notice, errorText } from '@web/components/listings/Notice';
import { useListingEdit } from '@web/components/listings/mine/use-listing-edit';
import { Button, Field, Input, Textarea } from '@web/components/ui';
import { fetchListingById, type SellerOwnListingDto } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

/** Loads the full description first, then shows the edit form. */
export function ListingEditPanel({ listing, onClose }: { listing: SellerOwnListingDto; onClose: () => void }) {
  const detail = useQuery({ queryKey: queryKeys.listing(listing.id), queryFn: () => fetchListingById(listing.id) });
  if (detail.isLoading) return <p className="text-caption text-ink-muted">جاري تحميل الإعلان...</p>;
  if (detail.isError) return <Notice tone="error">{errorText(detail.error)}</Notice>;
  return <EditForm listing={listing} initialDescription={detail.data?.listing.descriptionAr ?? ''} onClose={onClose} />;
}

/**
 * Sends only the fields that changed (the server treats the request as a partial update).
 * A lower price notifies buyers who saved the item to their favourites.
 */
function EditForm({ listing, initialDescription, onClose }: { listing: SellerOwnListingDto; initialDescription: string; onClose: () => void }) {
  const { fields: f, onlyVariant, priceError, hasNewText, save, submit } = useListingEdit(listing, initialDescription, onClose);
  const isSale = listing.listingType === 'sale';
  const isShop = listing.sellerChannel === 'merchant';
  const error = errorText(save.error);

  return (
    <form onSubmit={submit} className="space-y-4 border-t border-line pt-4">
      <Field label="العنوان">{(control) => <Input {...control} value={f.title} onChange={(e) => f.setTitle(e.target.value)} />}</Field>
      <Field label="الوصف">{(control) => <Textarea {...control} rows={3} value={f.description} onChange={(e) => f.setDescription(e.target.value)} />}</Field>
      {hasNewText && listing.moderationStatus === 'active' && (
        <p role="status" className="text-caption text-ink-muted">قد تراجع الإدارة النص الجديد قبل أن يعود الإعلان للظهور.</p>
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
