import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShoppingBag } from 'lucide-react';
import { OPTIONAL_INSPECTION_FEE_AGOROT } from '@domain/pricing/fees';
import { FavoriteButton } from '@web/components/FavoriteButton';
import { Notice } from '@web/components/listings/Notice';
import { OfferForm } from '@web/components/listings/OfferForm';
import { StickyActionBar } from '@web/components/listings/StickyActionBar';
import { Button, Money } from '@web/components/ui';
import { addToCart, createOffer, requestInspection, type ListingItemDto, type ListingVariantDto } from '@web/lib/api';
import { invalidateAfterOrderMutation, queryKeys } from '@web/lib/query-keys';

type Result = { tone: 'success' | 'error'; text: string } | null;

function stockLabel(variant: ListingVariantDto): string {
  if (variant.isInspectionReserved) {
    return variant.availableStock > 0 ? `المتوفر: ${variant.availableStock} (قطعة محجوزة للفحص)` : 'محجوز للفحص';
  }
  return variant.availableStock > 0 ? `المتوفر: ${variant.availableStock}` : 'غير متوفر';
}

function VariantPicker({
  variants,
  activeId,
  onSelect,
}: {
  variants: ListingVariantDto[];
  activeId: string | undefined;
  onSelect: (variantId: string) => void;
}) {
  return (
    <fieldset className="space-y-2 border-0 p-0">
      <legend className="mb-2 text-subhead font-medium text-ink">المقاس</legend>
      <div className="flex flex-wrap gap-2">
        {variants.map((variant) => (
          <button
            key={variant.id}
            type="button"
            aria-pressed={activeId === variant.id}
            onClick={() => onSelect(variant.id)}
            className={`min-h-11 rounded-control px-3 text-caption font-medium transition-[background-color,box-shadow] duration-150 ${
              activeId === variant.id ? 'bg-surface text-ink ring-2 ring-ink' : 'bg-surface text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken'
            }`}
          >
            <bdi dir="ltr">{variant.sizeLabel}</bdi> · {variant.colorAr} · {stockLabel(variant)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Add to cart, request a paid inspection and make a price offer; each reports its result in one shared notice. */
function useBuyActions(listingId: string, userId: string) {
  const client = useQueryClient();
  const [result, setResult] = useState<Result>(null);
  const onError = (error: Error) => setResult({ tone: 'error', text: error.message });

  const cart = useMutation({
    mutationFn: (variantId: string) => addToCart({ listingId, variantId, quantity: 1 }),
    onSuccess: () => {
      setResult({ tone: 'success', text: 'أُضيفت القطعة إلى السلة. تُحجز عند بدء الدفع فقط.' });
      return client.invalidateQueries({ queryKey: queryKeys.cart(userId) });
    },
    onError,
  });
  const inspection = useMutation({
    mutationFn: (variantId: string) => requestInspection(listingId, variantId),
    onSuccess: () => {
      setResult({ tone: 'success', text: 'أُرسل طلب الفحص. تُحجز القطعة بعد تأكيد البائع.' });
      return invalidateAfterOrderMutation(client);
    },
    onError,
  });
  const offer = useMutation({
    mutationFn: (params: { variantId: string; offeredPriceAgorot: number }) => createOffer(listingId, params),
    onSuccess: (res) => {
      setResult({ tone: 'success', text: res.noteAr });
      return client.invalidateQueries({ queryKey: queryKeys.myOffers(userId) });
    },
    onError,
  });
  return { result, cart, inspection, offer };
}

/** Add to cart, plus a paid inspection request for listings the seller handles themselves. */
function BuyButtons({ item, variant, actions: { cart, inspection } }: {
  item: ListingItemDto;
  variant: ListingVariantDto;
  actions: ReturnType<typeof useBuyActions>;
}) {
  const outOfStock = variant.availableStock < 1;
  return (
    <div className="grid grid-cols-1 gap-2">
      <StickyActionBar>
        <Button className="h-12" disabled={outOfStock || cart.isPending} onClick={() => cart.mutate(variant.id)}>
          <ShoppingBag className="size-4" aria-hidden="true" />
          أضف إلى السلة
        </Button>
      </StickyActionBar>
      {item.serviceMode === 'self' && (
        <Button variant="tonal" disabled={outOfStock || inspection.isPending} onClick={() => inspection.mutate(variant.id)}>
          <span>طلب فحص مسبق (<Money agorot={OPTIONAL_INSPECTION_FEE_AGOROT} />)</span>
        </Button>
      )}
    </div>
  );
}

/** Size picker, cart, paid inspection and price offer for a buyer viewing someone else's listing. */
export function ListingBuyPanel({
  item,
  userId,
  activeVariant,
  onSelectVariant,
}: {
  item: ListingItemDto;
  userId: string;
  activeVariant: ListingVariantDto | undefined;
  onSelectVariant: (variantId: string) => void;
}) {
  const actions = useBuyActions(item.id, userId);
  const { result, offer } = actions;
  const variants = item.variants ?? [];

  return (
    <div className="space-y-4">
      {variants.length > 0 && <VariantPicker variants={variants} activeId={activeVariant?.id} onSelect={onSelectVariant} />}
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
      {activeVariant && <BuyButtons item={item} variant={activeVariant} actions={actions} />}
      {activeVariant && item.isNegotiable && (
        <OfferForm
          isPending={offer.isPending}
          onSubmit={(agorot, reset) => offer.mutate({ variantId: activeVariant.id, offeredPriceAgorot: agorot }, { onSuccess: reset })}
        />
      )}
      <FavoriteButton listingId={item.id} />
    </div>
  );
}
