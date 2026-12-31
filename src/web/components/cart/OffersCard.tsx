import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorBanner } from '@web/components/admin/Banners';
import { Badge, Button, Card, Field, Input, Money } from '@web/components/ui';
import { addToCart, respondOffer, type OfferDto } from '@web/lib/api';
import { OFFER_STATUS_LABELS_AR, formatDeadlineCountdown, labelOrFallback, parseShekelsToAgorot } from '@web/lib/formatters';
import { invalidateAfterOrderMutation, queryKeys } from '@web/lib/query-keys';

function useOfferActions(userId: string | null, onAddedToCart: () => void) {
  const qc = useQueryClient();
  const respond = useMutation({
    mutationFn: (p: { id: string; action: 'accept' | 'reject' | 'counter'; counterPriceAgorot?: number }) =>
      respondOffer(p.id, { action: p.action, counterPriceAgorot: p.counterPriceAgorot }),
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.myOffers(userId) }),
      qc.invalidateQueries({ queryKey: queryKeys.navCounts(userId) }),
    ]),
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
    <p className="text-caption text-ink-muted">
      عرضك <Money agorot={offer.offeredPriceAgorot} />
      {offer.counterPriceAgorot !== null && <> · آخر عرض مقابل <Money agorot={offer.counterPriceAgorot} /></>}
      {offer.agreedPriceAgorot !== null && <> · السعر المتفق عليه <Money agorot={offer.agreedPriceAgorot} /></>}
    </p>
  );
}

/** Errors show under the offer whose button was pressed. */
function OfferItem({
  offer,
  actions: { respond, addToCartMutation, busy },
  nowMs,
  highlighted,
}: {
  offer: OfferDto;
  actions: OfferActions;
  nowMs: number;
  highlighted: boolean;
}) {
  const [counterOpen, setCounterOpen] = useState(false);
  const [counterInput, setCounterInput] = useState('');
  const [counterError, setCounterError] = useState<string | null>(null);
  const isConsumed = Boolean(offer.consumedAt);
  const acceptedExpired =
    !isConsumed &&
    offer.status === 'accepted' &&
    Boolean(offer.acceptedCheckoutExpiresAt && Date.parse(offer.acceptedCheckoutExpiresAt) <= nowMs);
  const counteredExpired =
    offer.status === 'countered' &&
    Boolean(offer.expiresAt && Date.parse(offer.expiresAt) <= nowMs);
  const badgeKey = isConsumed ? 'consumed' : acceptedExpired || counteredExpired ? 'expired' : offer.status;

  const sendCounter = () => {
    const agorot = parseShekelsToAgorot(counterInput);
    if (!agorot || agorot <= 0) {
      setCounterError('أدخل سعراً صالحاً بالشيكل.');
      return;
    }
    setCounterError(null);
    respond.mutate({ id: offer.id, action: 'counter', counterPriceAgorot: agorot }, {
      onSuccess: () => { setCounterOpen(false); setCounterInput(''); },
    });
  };

  return (
    <li
      id={`buyer-item-${offer.id}`}
      className={`space-y-related py-group first:pt-0 last:pb-0 ${highlighted ? 'rounded-tile bg-info-soft/40 p-tile-pad' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to={`/items/${offer.listingId}`} className="inline-flex min-h-11 items-center text-subhead font-semibold text-ink no-underline hover:underline">
          {offer.listingTitle} (<bdi dir="ltr">{offer.sizeLabel}</bdi>)
        </Link>
        <Badge tone={acceptedExpired || counteredExpired ? 'danger' : isConsumed ? 'brand' : 'neutral'}>
          {labelOrFallback(OFFER_STATUS_LABELS_AR, badgeKey)}
        </Badge>
      </div>
      <OfferPrices offer={offer} />
      {isConsumed && (
        <p className="text-caption font-medium text-ink-muted">تم استخدام السعر المتفق عليه في طلبك.</p>
      )}
      {offer.status === 'accepted' && !isConsumed && !acceptedExpired && offer.acceptedCheckoutExpiresAt && (
        <p className="flex items-center gap-1.5 text-caption font-medium text-accent">
          <Clock className="size-4" aria-hidden="true" />
          <span>مهلة إتمام الشراء بالسعر المتفق عليه: <bdi dir="ltr" className="tabular-nums">{formatDeadlineCountdown(offer.acceptedCheckoutExpiresAt, nowMs)}</bdi></span>
        </p>
      )}
      {offer.status === 'countered' && offer.turn === 'buyer' && !counteredExpired && (
        <div className="space-y-2">
          <div className="grid gap-2 sm:flex sm:flex-wrap">
            <Button disabled={busy} onClick={() => respond.mutate({ id: offer.id, action: 'accept' })} fullWidthOnMobile>
              قبول العرض المقابل
            </Button>
            <Button variant="tonal" disabled={busy} aria-expanded={counterOpen} onClick={() => setCounterOpen((v) => !v)} fullWidthOnMobile>
              اقتراح سعر آخر
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => respond.mutate({ id: offer.id, action: 'reject' })} fullWidthOnMobile>
              رفض
            </Button>
          </div>
          {counterOpen && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <Field label="السعر المقترح بالشيكل" error={counterError ?? undefined} className="max-w-xs flex-1">
                {(control) => (
                  <Input
                    {...control}
                    dir="ltr"
                    inputMode="decimal"
                    value={counterInput}
                    onChange={(e) => { setCounterInput(e.target.value); setCounterError(null); }}
                    placeholder="85"
                  />
                )}
              </Field>
              <Button disabled={busy} onClick={sendCounter}>إرسال العرض</Button>
            </div>
          )}
        </div>
      )}
      {offer.status === 'accepted' && !isConsumed && !acceptedExpired && (
        <Button disabled={busy} onClick={() => addToCartMutation.mutate(offer)} fullWidthOnMobile>
          إضافة بالسعر المتفق عليه للسلة
        </Button>
      )}
      {acceptedExpired && (
        <Link to={`/items/${offer.listingId}`} className="inline-flex min-h-11 items-center text-caption font-semibold text-ink underline underline-offset-4">
          شراء بالسعر الحالي أو تقديم عرض جديد
        </Link>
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
  nowMs = Date.now(),
  highlightId,
  onAddedToCart,
}: {
  offers: readonly OfferDto[];
  userId: string | null;
  nowMs?: number;
  highlightId?: string | null;
  onAddedToCart: () => void;
}) {
  const actions = useOfferActions(userId, onAddedToCart);
  return (
    <Card aria-labelledby="offers-title" className="space-y-group">
      <h2 id="offers-title" className="text-heading font-semibold text-ink">عروضي السعرية</h2>
      <ul className="list-none divide-y divide-line p-0">
        {offers.map((offer) => (
          <OfferItem key={offer.id} offer={offer} actions={actions} nowMs={nowMs} highlighted={highlightId === offer.id} />
        ))}
      </ul>
    </Card>
  );
}
