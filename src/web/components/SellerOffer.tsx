import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { parseShekelsToAgorot } from '@shared/arabic/normalize';
import { type OfferDto, respondOffer } from '@web/lib/api';
import { OFFER_STATUS_LABELS_AR, labelOrFallback } from '@web/lib/formatters';
import { Money } from './Badges';

export function SellerOffer({ offer }: { offer: OfferDto }) {
  const client = useQueryClient();
  const [price, setPrice] = useState('');
  const amount = parseShekelsToAgorot(price);
  const valid = amount !== null && amount > 0 && amount <= 10_000_000;
  const reply = useMutation({
    mutationFn: (body: Parameters<typeof respondOffer>[1]) => respondOffer(offer.id, body),
    onSuccess: () => {
      setPrice('');
      return client.invalidateQueries({ queryKey: ['my-offers'] });
    },
  });
  const canReply = offer.turn === 'seller' && (offer.status === 'pending' || offer.status === 'countered');
  return (
    <div className="space-y-2 rounded-xl bg-[#faf8f4] p-3 text-xs">
      <span>
        {offer.listingTitle} (<bdi dir="ltr">{offer.sizeLabel}</bdi>) —{' '}
        <Money agorot={offer.agreedPriceAgorot ?? offer.counterPriceAgorot ?? offer.offeredPriceAgorot} />{' '}
        ({labelOrFallback(OFFER_STATUS_LABELS_AR, offer.status)})
      </span>
      {canReply && (
        <fieldset disabled={reply.isPending} className="flex flex-wrap items-center gap-2">
          <button type="button" className="rounded-lg bg-[#295b42] px-3 py-2 text-white"
            onClick={() => reply.mutate({ action: 'accept' })}>قبول</button>
          <button type="button" className="rounded-lg border px-3 py-2 text-(--accent-terracotta)"
            onClick={() => reply.mutate({ action: 'reject' })}>رفض</button>
          <input aria-label="السعر المقابل بالشيكل" inputMode="decimal" placeholder="السعر المقابل بالشيكل"
            className="w-36 rounded-lg border p-2" value={price} onChange={e => setPrice(e.target.value)} />
          <button type="button" disabled={!valid} className="rounded-lg border p-2 disabled:opacity-50"
            onClick={() => valid && reply.mutate({ action: 'counter', counterPriceAgorot: amount })}>
            إرسال عرض مقابل
          </button>
          {price && !valid && <span role="alert">أدخل سعراً بين ٠٫٠١ و١٠٠٬٠٠٠ شيكل.</span>}
          {reply.error && <span role="alert">{reply.error.message}</span>}
        </fieldset>
      )}
    </div>
  );
}
