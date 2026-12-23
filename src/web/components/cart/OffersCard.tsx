import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErrorBanner } from '@web/components/admin/Banners';
import { Badge, Button, Card, Money } from '@web/components/ui';
import { addToCart, respondOffer, type OfferDto } from '@web/lib/api';
import { OFFER_STATUS_LABELS_AR, labelOrFallback } from '@web/lib/formatters';
import { invalidateAfterOrderMutation, queryKeys } from '@web/lib/query-keys';

function useOfferActions(userId: string | null, onAddedToCart: () => void) {
  const qc = useQueryClient();
  const respond = useMutation({
    mutationFn: (p: { id: string; action: 'accept' | 'reject' }) => respondOffer(p.id, { action: p.action }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.myOffers(userId) }),
  });
  const addToCartMutation = useMutation({
    mutationFn: (offer: OfferDto) =>
      addToCart({ listingId: offer.listingId, variantId: offer.variantId, quantity: 1, offerId: offer.id }),
    onSuccess: () => {
      onAddedToCart();
      return Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.myOffers(userId) }),
        invalidateAfterOrderMutation(qc),
      ]);
    },
  });
  const busy = respond.isPending || addToCartMutation.isPending;
  return { respond, addToCartMutation, busy };
}

type OfferActions = ReturnType<typeof useOfferActions>;

function OfferPrices({ offer }: { offer: OfferDto }) {
  return (
    <p className="m-0 text-caption text-ink-muted">
      عرضك <Money agorot={offer.offeredPriceAgorot} />
      {offer.counterPriceAgorot !== null && <> · آخر عرض مقابل <Money agorot={offer.counterPriceAgorot} /></>}
      {offer.agreedPriceAgorot !== null && <> · السعر المتفق عليه <Money agorot={offer.agreedPriceAgorot} /></>}
    </p>
  );
}

/** Errors show under the offer whose button was pressed. */
function OfferItem({ offer, actions: { respond, addToCartMutation, busy } }: { offer: OfferDto; actions: OfferActions }) {
  return (
    <li className="space-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-subhead font-semibold text-ink">
          {offer.listingTitle} (<bdi dir="ltr">{offer.sizeLabel}</bdi>)
        </span>
        <Badge tone="neutral">{labelOrFallback(OFFER_STATUS_LABELS_AR, offer.status)}</Badge>
      </div>
      <OfferPrices offer={offer} />
      {offer.status === 'countered' && offer.turn === 'buyer' && (
        <div className="grid gap-2 sm:flex">
          <Button disabled={busy} onClick={() => respond.mutate({ id: offer.id, action: 'accept' })} fullWidthOnMobile>
            قبول العرض المقابل
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => respond.mutate({ id: offer.id, action: 'reject' })} fullWidthOnMobile>
            رفض
          </Button>
        </div>
      )}
      {offer.status === 'accepted' && (
        <Button disabled={busy} onClick={() => addToCartMutation.mutate(offer)} fullWidthOnMobile>
          إضافة بالسعر المتفق عليه للسلة
        </Button>
      )}
      {respond.variables?.id === offer.id && (
        <ErrorBanner message={respond.error ? `تعذّر الرد على العرض. ${respond.error.message}` : undefined} />
      )}
      {addToCartMutation.variables?.id === offer.id && (
        <ErrorBanner message={addToCartMutation.error ? `تعذّرت إضافة العرض. ${addToCartMutation.error.message}` : undefined} />
      )}
    </li>
  );
}

/** The buyer's price offers: answer a counter-offer, or add an accepted offer to the cart at the agreed price. */
export function OffersCard({
  offers,
  userId,
  onAddedToCart,
}: {
  offers: readonly OfferDto[];
  userId: string | null;
  onAddedToCart: () => void;
}) {
  const actions = useOfferActions(userId, onAddedToCart);
  return (
    <Card aria-labelledby="offers-title" className="space-y-3">
      <h2 id="offers-title" className="m-0 text-heading font-semibold text-ink">عروضي السعرية</h2>
      <ul className="m-0 list-none divide-y divide-line p-0">
        {offers.map((offer) => <OfferItem key={offer.id} offer={offer} actions={actions} />)}
      </ul>
    </Card>
  );
}
