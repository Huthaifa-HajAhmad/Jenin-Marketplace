import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { calculateProceeds, validateMerchantDiscount } from '@domain/pricing/fees';
import { draftErrors, focusFirstInvalid, type DraftErrors } from '@web/components/listings/create/draft-errors';
import { clearListingDraft, readListingDraft, saveListingDraft } from '@web/components/listings/create/draft-storage';
import { buildListingPayload, draftAmounts, INITIAL_DRAFT, type ListingDraft } from '@web/components/listings/create/listing-draft';
import type { UploadedPhoto } from '@web/components/listings/create/use-photo-uploads';
import { errorText } from '@web/components/listings/Notice';
import { createListing, type AuthUser } from '@web/lib/api';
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

interface FormState {
  draft: ListingDraft;
  photos: UploadedPhoto[];
}

/** The draft and its photos. Every change is saved in this tab, so leaving the page loses nothing. */
function useSavedDraft(user: AuthUser) {
  // "/sell?type=donation" comes from the donation pages, so the form opens as a donation.
  const [searchParams] = useSearchParams();
  // Reload and Back keep this key; pressing a link makes a new one.
  const location = useLocation();
  const visit = `${location.key}${location.search}`;
  const purpose: Partial<ListingDraft> = searchParams.get('type') === 'donation' ? { listingType: 'donation', serviceMode: 'self' } : {};
  const emptyForm = (): FormState => ({ draft: { ...INITIAL_DRAFT, area: user.area, ...purpose }, photos: [] });

  const [saved] = useState(() => readListingDraft(user.id));
  const [resets, setResets] = useState(0);
  const [isRestored, setIsRestored] = useState(saved !== null);
  const [form, setForm] = useState<FormState>(() =>
    saved ? { draft: { ...INITIAL_DRAFT, ...saved.draft, ...(saved.visit === visit ? {} : purpose) }, photos: saved.photos } : emptyForm(),
  );
  const isChanged = useRef(false);

  const update = (change: (prev: FormState) => FormState) => {
    isChanged.current = true;
    setForm(change);
  };
  useEffect(() => {
    if (isChanged.current) saveListingDraft(user.id, { ...form, visit });
  }, [user.id, form, visit]);

  const forget = () => {
    isChanged.current = false;
    clearListingDraft();
  };
  const startOver = () => {
    forget();
    setIsRestored(false);
    setResets((count) => count + 1);
    setForm(emptyForm());
  };
  return { ...form, update, forget, isRestored, resets, startOver };
}

/**
 * The new-listing form: the draft, its photos, the price checks and publishing.
 * After publishing, an approved listing opens its page; one waiting for review opens "my listings".
 */
export function useCreateListing(user: AuthUser) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const { draft, photos, update, forget, isRestored, resets, startOver } = useSavedDraft(user);
  const [priceTouched, setPriceTouched] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [managedSubmittedId, setManagedSubmittedId] = useState<string | null>(null);

  const problems = draftErrors(draft, photos.length);
  const priceOnly: DraftErrors = priceTouched ? { price: draftAmounts(draft).priceAgorot > 0 ? undefined : problems.price, estimatedValue: problems.estimatedValue } : {};

  const submit = useMutation({
    mutationFn: () => createListing(buildListingPayload(draft, photos.map((p) => p.photoId))),
    onSuccess: (res) => {
      forget();
      void invalidateAfterListingMutation(client);
      if (draft.listingType === 'sale' && draft.serviceMode === 'managed') {
        setManagedSubmittedId(res.listing.id);
        return;
      }
      navigate(res.moderationStatus === 'active' ? `/items/${res.listing.id}` : `/my-listings?listingId=${encodeURIComponent(res.listing.id)}`);
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submit.isPending) return;
    if (Object.keys(problems).length === 0) return submit.mutate();
    setShowErrors(true);
    // Wait for the messages to appear, so the first one can be found on the page.
    const form = event.currentTarget;
    window.setTimeout(() => focusFirstInvalid(form));
  };

  return {
    draft, photos, submit, handleSubmit, isRestored, resets, managedSubmittedId,
    patch: (change: Partial<ListingDraft>) => update((prev) => ({ ...prev, draft: { ...prev.draft, ...change } })),
    setPhotos: (change: (prev: UploadedPhoto[]) => UploadedPhoto[]) => update((prev) => ({ ...prev, photos: change(prev.photos) })),
    startOver: () => {
      startOver();
      setShowErrors(false);
      setPriceTouched(false);
      setManagedSubmittedId(null);
    },
    errors: showErrors ? problems : priceOnly,
    needsAnswers: showErrors && Object.keys(problems).length > 0,
    isSale: draft.listingType === 'sale',
    proceeds: draftProceeds(draft),
    discount: draftDiscount(draft),
    hasPrice: draftAmounts(draft).priceAgorot > 0,
    markPriceTouched: () => setPriceTouched(true),
    submitError: errorText(submit.error),
  };
}

export type CreateListingForm = ReturnType<typeof useCreateListing>;
