import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { calculateProceeds, validateMerchantDiscount } from '@domain/pricing/fees';
import { buildListingPayload, draftAmounts, INITIAL_DRAFT, type ListingDraft } from '@web/components/listings/create/listing-draft';
import type { UploadedPhoto } from '@web/components/listings/create/use-photo-uploads';
import { errorText } from '@web/components/listings/Notice';
import { createListing } from '@web/lib/api';
import { invalidateAfterListingMutation } from '@web/lib/query-keys';

/** A shop sale must be a real discount on the shop's regular price; anything else has no discount check. */
function draftDiscount(draft: ListingDraft) {
  const { priceAgorot, regularAgorot } = draftAmounts(draft);
  const isShopSale = draft.listingType === 'sale' && draft.sellerChannel === 'merchant';
  return isShopSale && regularAgorot && priceAgorot > 0 ? validateMerchantDiscount(regularAgorot, priceAgorot) : null;
}

/** Fees and net payout. "We sell it for you" charges on the estimated value, or the price when that is empty. */
function draftProceeds(draft: ListingDraft) {
  const { priceAgorot, estimatedAgorot } = draftAmounts(draft);
  const serviceMode = draft.listingType === 'sale' ? draft.serviceMode : 'self';
  return calculateProceeds({
    listingType: draft.listingType,
    serviceMode,
    salePriceAgorot: priceAgorot,
    estimatedValueAgorot: serviceMode === 'managed' ? (estimatedAgorot ?? priceAgorot) : null,
  });
}

/**
 * The new-listing form: the draft, its photos, the price checks and publishing.
 * After publishing, an approved listing opens its page; one waiting for review opens "my listings".
 */
export function useCreateListing(userArea: string | undefined) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [draft, setDraft] = useState<ListingDraft>(INITIAL_DRAFT);
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [priceTouched, setPriceTouched] = useState(false);
  const patch = (change: Partial<ListingDraft>) => setDraft((prev) => ({ ...prev, ...change }));

  const isSale = draft.listingType === 'sale';
  const proceeds = draftProceeds(draft);
  const showPriceError = isSale && (priceTouched || draft.priceInput.trim() !== '');
  const priceError = showPriceError && !proceeds.valid ? (proceeds.error ?? null) : null;

  const submit = useMutation({
    mutationFn: () => createListing(buildListingPayload(draft, photos.map((p) => p.photoId), userArea || 'جنين')),
    onSuccess: (res) => {
      void invalidateAfterListingMutation(client);
      navigate(res.moderationStatus === 'active' ? `/items/${res.listing.id}` : '/my-listings');
    },
  });

  return {
    draft, patch, photos, setPhotos, isSale, proceeds, priceError, submit,
    discount: draftDiscount(draft),
    hasPrice: draftAmounts(draft).priceAgorot > 0,
    markPriceTouched: () => setPriceTouched(true),
    submitError: errorText(submit.error),
  };
}

export type CreateListingForm = ReturnType<typeof useCreateListing>;
