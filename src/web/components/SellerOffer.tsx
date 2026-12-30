import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { parseShekelsToAgorot } from '@shared/arabic/normalize';
import { Button, Field, Input, Money } from '@web/components/ui';
import { type OfferDto, respondOffer } from '@web/lib/api';
import { OFFER_STATUS_LABELS_AR, labelOrFallback } from '@web/lib/formatters';

const MAX_COUNTER_AGOROT = 10_000_000;

function OfferSummary({ offer }: { offer: OfferDto }) {
  return (
    <p className="text-body text-ink">
      {offer.listingTitle} (<bdi dir="ltr">{offer.sizeLabel}</bdi>) ·{' '}
      <Money agorot={offer.agreedPriceAgorot ?? offer.counterPriceAgorot ?? offer.offeredPriceAgorot} className="font-semibold" />{' '}
      <span className="text-caption text-ink-muted">({labelOrFallback(OFFER_STATUS_LABELS_AR, offer.status)})</span>
    </p>
  );
}

/** The counter price box. The button stays off until the price is between 0.01 and 100,000 shekels. */
function CounterOfferForm({ price, onPriceChange, pending, onCounter }: {
  price: string;
  onPriceChange: (price: string) => void;
  pending: boolean;
  onCounter: (counterPriceAgorot: number) => void;
}) {
  const amount = parseShekelsToAgorot(price);
  const valid = amount !== null && amount > 0 && amount <= MAX_COUNTER_AGOROT;
  const priceError = price && !valid ? 'أدخل سعراً بين 0.01 و100,000 شيكل.' : null;
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <Field label="السعر المقابل بالشيكل" error={priceError} className="sm:w-56">
        {(control) => (
          <Input {...control} inputMode="decimal" placeholder="مثال: 90" value={price} onChange={(e) => onPriceChange(e.target.value)} />
        )}
      </Field>
      <Button
        variant="secondary"
        disabled={!valid || pending}
        className="sm:mt-8"
        onClick={() => amount !== null && valid && onCounter(amount)}
      >
        إرسال عرض مقابل
      </Button>
    </div>
  );
}

/** One buyer offer on the seller's side: accept, reject, or send a counter price. */
export function SellerOffer({ offer, highlighted = false }: { offer: OfferDto; highlighted?: boolean }) {
  const client = useQueryClient();
  const [price, setPrice] = useState('');
  const [replyNotice, setReplyNotice] = useState<string | null>(null);
  const reply = useMutation({
    mutationFn: (body: Parameters<typeof respondOffer>[1]) => respondOffer(offer.id, body),
    onSuccess: (_res, vars) => {
      setPrice('');
      setReplyNotice(
        vars.action === 'accept'
          ? 'قُبل العرض. ننتظر إتمام المشتري للطلب.'
          : vars.action === 'counter'
            ? 'أُرسل السعر المقابل. ننتظر رد المشتري.'
            : 'تم رفض العرض.',
      );
      return client.invalidateQueries({ queryKey: ['my-offers'] });
    },
  });
  const canReply = offer.turn === 'seller' && (offer.status === 'pending' || offer.status === 'countered');

  return (
    <div id={`seller-offer-${offer.id}`} className={`space-y-3 rounded-tile bg-sunken p-3 ${highlighted ? 'ring-2 ring-brand' : ''}`}>
      <OfferSummary offer={offer} />
      {replyNotice && <p role="status" className="text-caption font-medium text-brand">{replyNotice}</p>}
      {canReply && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button size="sm" disabled={reply.isPending} onClick={() => reply.mutate({ action: 'accept' })}>قبول</Button>
            <Button size="sm" variant="secondary" disabled={reply.isPending} onClick={() => reply.mutate({ action: 'reject' })} className="text-danger">
              رفض
            </Button>
          </div>
          <CounterOfferForm
            price={price}
            onPriceChange={setPrice}
            pending={reply.isPending}
            onCounter={(counterPriceAgorot) => reply.mutate({ action: 'counter', counterPriceAgorot })}
          />
          {reply.error && <p role="alert" className="text-caption font-medium text-danger">{reply.error.message}</p>}
        </div>
      )}
    </div>
  );
}
