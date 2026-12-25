import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { normalizeDigits, parseShekelsToAgorot } from '@shared/arabic/normalize';
import { updateSellerListing, type SellerOwnListingDto } from '@web/lib/api';
import { invalidateAfterListingMutation } from '@web/lib/query-keys';

type Variant = NonNullable<SellerOwnListingDto['variants']>[number];

interface EditValues {
  title: string;
  description: string;
  price: string;
  originalPrice: string;
  stock: string;
}

// Agorot (1/100 shekel) as plain editable shekels, for example 2050 -> "20.5".
const shekelsText = (agorot: number | null) => (agorot === null ? '' : String(agorot / 100));

/** Price changes for a sale. Returns null when the price is not a number above zero. */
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

/** Only the fields that differ from the saved listing. Returns null when the price is not valid. */
function changedFields(listing: SellerOwnListingDto, initialDescription: string, onlyVariant: Variant | undefined, values: EditValues) {
  const payload: Record<string, unknown> = {};
  if (values.title.trim() !== listing.titleAr) payload.titleAr = values.title.trim();
  if (values.description.trim() && values.description.trim() !== initialDescription) payload.descriptionAr = values.description.trim();
  if (listing.listingType === 'sale') {
    const prices = priceChanges(listing, values);
    if (!prices) return null;
    Object.assign(payload, prices);
  }
  const stockCount = Number.parseInt(normalizeDigits(values.stock), 10);
  if (onlyVariant && Number.isInteger(stockCount) && stockCount !== onlyVariant.physicalStock) payload.physicalStock = stockCount;
  return payload;
}

/**
 * The edit form's values and its submit. Stock can only be edited when the listing
 * has a single size and colour. Closing without changes sends nothing.
 */
export function useListingEdit(listing: SellerOwnListingDto, initialDescription: string, onClose: () => void) {
  const client = useQueryClient();
  const onlyVariant = listing.variants?.length === 1 ? listing.variants[0] : undefined;
  const [title, setTitle] = useState(listing.titleAr);
  const [description, setDescription] = useState(initialDescription);
  const [price, setPrice] = useState(shekelsText(listing.priceAgorot));
  const [originalPrice, setOriginalPrice] = useState(shekelsText(listing.regularPriceAgorot));
  const [stock, setStock] = useState(onlyVariant ? String(onlyVariant.physicalStock) : '');
  const [priceError, setPriceError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) => updateSellerListing(listing.id, payload),
    onSuccess: () => {
      onClose();
      return invalidateAfterListingMutation(client);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const payload = changedFields(listing, initialDescription, onlyVariant, { title, description, price, originalPrice, stock });
    if (!payload) {
      setPriceError('أدخل سعراً أكبر من صفر.');
      return;
    }
    setPriceError(null);
    if (Object.keys(payload).length === 0) return onClose();
    save.mutate(payload);
  };

  const fields = { title, setTitle, description, setDescription, price, setPrice, originalPrice, setOriginalPrice, stock, setStock };
  const hasNewText = title.trim() !== listing.titleAr || description.trim() !== initialDescription;
  return { fields, onlyVariant, priceError, hasNewText, save, submit };
}
