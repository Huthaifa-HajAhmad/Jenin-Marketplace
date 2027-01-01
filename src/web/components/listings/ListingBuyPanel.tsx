import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, LoaderCircle, ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { OPTIONAL_INSPECTION_FEE_AGOROT } from '@domain/pricing/fees';
import { Notice } from '@web/components/listings/Notice';
import { OfferForm } from '@web/components/listings/OfferForm';
import { StickyActionBar } from '@web/components/listings/StickyActionBar';
import { VariantPicker } from '@web/components/listings/VariantPicker';
import { Button, Money, Select, buttonClass } from '@web/components/ui';
import { addToCart, createOffer, fetchCart, requestInspection, type ListingItemDto, type ListingVariantDto } from '@web/lib/api';
import { invalidateAfterOrderMutation, queryKeys } from '@web/lib/query-keys';

/** The answer to one action: its own success text, or why it failed. */
function ActionNotice({ action, success }: { action: { isSuccess: boolean; error: Error | null }; success: ReactNode }) {
  if (action.error) return <Notice tone="error">{action.error.message}</Notice>;
  return action.isSuccess ? <Notice tone="success">{success}</Notice> : null;
}

/** Replaces the add button once the item is in the cart. After adding, focus moves here because the old button is gone. */
function CartLink({ wasJustAdded }: { wasJustAdded: boolean }) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (wasJustAdded) linkRef.current?.focus({ preventScroll: true });
  }, [wasJustAdded]);
  return (
    <Link ref={linkRef} to="/cart" className={buttonClass({ className: wasJustAdded ? 'h-12 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-200' : 'h-12' })}>
      {wasJustAdded ? <Check className="size-5" aria-hidden="true" /> : <ShoppingBag className="size-4" aria-hidden="true" />}
      عرض السلة
    </Link>
  );
}

function CartAction({ item, variant, userId }: { item: ListingItemDto; variant: ListingVariantDto; userId: string }) {
  const client = useQueryClient();
  const [quantity, setQuantity] = useState(1);
  const { data: cart } = useQuery({ queryKey: queryKeys.cart(userId), queryFn: () => fetchCart() });
  const maxQty = Math.min(variant.availableStock, 10);
  const effectiveQty = Math.min(quantity, Math.max(1, maxQty));
  const add = useMutation({
    mutationFn: () => addToCart({ listingId: item.id, variantId: variant.id, quantity: effectiveQty }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.cart(userId) }),
  });
  const isInCart = Boolean(cart?.groups.some((group) => group.items.some((line) => line.variantId === variant.id)));

  return (
    <div className="space-y-3">
      {maxQty > 1 && !isInCart && (
        <label className="flex items-center gap-3 text-subhead font-medium text-ink">
          <span>الكمية</span>
          <Select
            aria-label="الكمية"
            value={effectiveQty}
            onChange={(e) => setQuantity(Number(e.target.value))}
            wrapperClassName="w-24"
          >
            {Array.from({ length: maxQty }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </Select>
        </label>
      )}
      <StickyActionBar
        message={<ActionNotice action={add} success="أُضيفت القطعة إلى السلة. تُحجز عند بدء الدفع فقط." />}
        price={<Money agorot={variant.variantPriceAgorot ?? item.priceAgorot} />}
      >
        {isInCart ? (
          <CartLink wasJustAdded={add.isSuccess} />
        ) : (
          // While adding, the button ignores presses instead of being disabled, because disabling it would drop keyboard focus.
          <Button
            className="h-12"
            disabled={variant.availableStock < 1 && !add.isPending}
            aria-busy={add.isPending}
            onClick={() => { if (!add.isPending) add.mutate(); }}
          >
            {add.isPending
              ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
              : <ShoppingBag className="size-4" aria-hidden="true" />}
            {add.isPending ? 'جارٍ الإضافة…' : 'أضف إلى السلة'}
          </Button>
        )}
      </StickyActionBar>
    </div>
  );
}

/** A paid check by the shop before buying, for items the seller handles themselves. */
function InspectionAction({ listingId, variant }: { listingId: string; variant: ListingVariantDto }) {
  const client = useQueryClient();
  const request = useMutation({
    mutationFn: () => requestInspection(listingId, variant.id),
    onSuccess: () => invalidateAfterOrderMutation(client),
  });
  return (
    <div className="grid gap-2">
      <Button variant="tonal" disabled={variant.availableStock < 1 || request.isPending} onClick={() => request.mutate()}>
        <span>طلب فحص مسبق (<Money agorot={OPTIONAL_INSPECTION_FEE_AGOROT} />)</span>
      </Button>
      <p className="text-caption text-ink-muted">
        تُستحق الرسوم (<Money agorot={OPTIONAL_INSPECTION_FEE_AGOROT} />) عند المطابقة حتى لو تراجعت، ويتحمّلها البائع عند اختلاف جوهري.
      </p>
      <ActionNotice
        action={request}
        success={
          <>
            أُرسل طلب الفحص. تُحجز القطعة بعد تأكيد البائع. تابع حالته في{' '}
            <Link to="/orders" className="font-semibold underline underline-offset-4">طلباتي</Link>.
          </>
        }
      />
    </div>
  );
}

/** Most buyers pay the listed price, so the offer form stays closed until someone asks for it. */
function OfferAction({ listingId, variantId, userId }: { listingId: string; variantId: string; userId: string }) {
  const client = useQueryClient();
  const [isOpen, setIsOpen] = useState(false);
  const offer = useMutation({
    mutationFn: (offeredPriceAgorot: number) => createOffer(listingId, { variantId, offeredPriceAgorot }),
    onSuccess: () => {
      setIsOpen(false);
      return client.invalidateQueries({ queryKey: queryKeys.myOffers(userId) });
    },
  });
  return (
    <div className="grid gap-2">
      <Button variant="tonal" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>اقترح سعراً</Button>
      {isOpen && <OfferForm isPending={offer.isPending} onSubmit={(agorot) => offer.mutate(agorot)} />}
      <ActionNotice
        action={offer}
        success={
          offer.data?.offer.status === 'rejected'
            ? offer.data.noteAr
            : (
              <>
                {offer.data?.noteAr ?? 'أُرسل عرضك للبائع.'} تابع الرد في{' '}
                <Link to="/orders" className="font-semibold underline underline-offset-4">طلباتي</Link>.
              </>
            )
        }
      />
    </div>
  );
}

export function ListingSecondaryActions({
  item,
  userId,
  activeVariant,
}: {
  item: ListingItemDto;
  userId: string;
  activeVariant: ListingVariantDto | undefined;
}) {
  if (!activeVariant || (item.serviceMode !== 'self' && !item.isNegotiable)) return null;
  return (
    <div className="grid items-start gap-2 sm:auto-cols-fr sm:grid-flow-col">
      {item.serviceMode === 'self' && <InspectionAction listingId={item.id} variant={activeVariant} />}
      {item.isNegotiable && <OfferAction listingId={item.id} variantId={activeVariant.id} userId={userId} />}
    </div>
  );
}

/** Size and primary cart action for a buyer viewing someone else's listing. */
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
  if (!activeVariant) return null;
  return (
    <div className="space-y-4">
      <VariantPicker isShop={item.sellerChannel === 'merchant'} variants={item.variants ?? []} active={activeVariant} onSelect={onSelectVariant} />
      {/* A new size starts with no message from the previous one. */}
      <CartAction key={activeVariant.id} item={item} variant={activeVariant} userId={userId} />
    </div>
  );
}
