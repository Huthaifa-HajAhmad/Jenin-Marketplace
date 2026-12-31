import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Lock, PackageSearch, RotateCcw, Store, Truck } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { computeDiscountPct } from '@domain/pricing/fees';
import { ChannelBadge, InspectedProductBadge, VerifiedMerchantBadge } from '@web/components/Badges';
import { FavoriteButton } from '@web/components/FavoriteButton';
import { CONDITION_META } from '@domain/listings/rules';
import { ChannelSellerReviews } from '@web/components/listings/ChannelSellerReviews';
import { ListingBuyPanel, ListingSecondaryActions, VariantPicker } from '@web/components/listings/ListingBuyPanel';
import { ListingGallery } from '@web/components/listings/ListingGallery';
import { ListingMeasurements } from '@web/components/listings/ListingMeasurements';
import { ListingSellerCard } from '@web/components/listings/ListingSellerCard';
import { PHOTO_BUTTON } from '@web/components/listings/photo-button';
import { ShareButton } from '@web/components/listings/ShareButton';
import { StickyActionBar } from '@web/components/listings/StickyActionBar';
import { ListingChat } from '@web/components/messages/ListingChat';
import { ReturnTerms } from '@web/components/ReturnTerms';
import { Skeleton } from '@web/components/ui/shadcn/skeleton';
import { buttonClass, EmptyState, Money } from '@web/components/ui';
import { fetchListingById, isAccountVerified, type AuthUser, type ListingItemDto, type ListingVariantDto } from '@web/lib/api';
import { FULFILLMENT_LABELS_AR } from '@web/lib/formatters';
import { queryKeys } from '@web/lib/query-keys';
import { ApiError } from '@web/lib/http';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';
import { useMe } from '@web/lib/use-shell';

/**
 * The route wrapper keys the page by listing id, so moving from one listing to
 * another starts with fresh local state (photo, size, notices, open forms).
 */
export function ListingDetailPage() {
  const { id = '' } = useParams();
  return <ListingDetail key={id} id={id} />;
}

function ListingDetailSkeleton() {
  return (
    <div role="status" aria-label="جاري تحميل القطعة" className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-10">
      <Skeleton className="aspect-[4/5] rounded-card lg:col-span-7" />
      <div className="space-y-3 lg:col-span-5">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  );
}

function ListingNotFound({ error }: { error: Error | null }) {
  if (error instanceof ApiError && error.status === 403) {
    return (
      <EmptyState
        icon={Lock}
        title="الدخول بدعوة للمشتركين"
        action={<Link to={SIGN_IN_AND_RETURN} className={buttonClass()}>سجّل الدخول للمتابعة</Link>}
      />
    );
  }
  return (
    <EmptyState
      icon={PackageSearch}
      title={error?.message ?? 'لم نجد هذه القطعة.'}
      action={<Link to="/" className={buttonClass()}>العودة إلى التصفح</Link>}
    />
  );
}

function ListingBackButton() {
  const navigate = useNavigate();
  const location = useLocation();
  const goBack = () => {
    const idx = (window.history.state as { idx?: unknown } | null)?.idx;
    const canGoBack = typeof idx === 'number' ? idx > 0 : location.key !== 'default';
    if (canGoBack) navigate(-1);
    else navigate('/');
  };
  return (
    <button type="button" aria-label="رجوع" onClick={goBack} className={PHOTO_BUTTON}>
      <ArrowRight className="size-5" aria-hidden="true" />
    </button>
  );
}

function ListingDetail({ id }: { id: string }) {
  const { data: meData } = useMe();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.listing(id),
    queryFn: () => fetchListingById(id),
    enabled: Boolean(id),
  });

  if (isLoading) return <ListingDetailSkeleton />;
  if (isError || !data?.listing) return <ListingNotFound error={error} />;

  const item = data.listing;
  const user = meData?.user ?? null;
  const canBuy = user !== null && isAccountVerified(user) && user.id !== item.seller.id && item.listingType === 'sale';
  return (
    <div className="grid grid-cols-1 gap-cluster max-lg:pb-20 lg:grid-cols-12 lg:gap-region">
      <div className="contents lg:col-span-7 lg:block lg:space-y-region">
        <ListingGallery
          photos={item.photos}
          title={item.titleAr}
          hasCatalogPhoto={item.hasCatalogPhoto}
          leadingAction={<ListingBackButton />}
          actions={item.listingType === 'sale' && (
            <>
              {canBuy && <FavoriteButton listingId={item.id} />}
              <ShareButton listingId={item.id} title={item.titleAr} />
            </>
          )}
        />
        <ListingMeasurements item={item} className="max-lg:order-last" />
      </div>
      <div className="space-y-section lg:sticky lg:top-24 lg:col-span-5 lg:self-start">
        <ListingSummary item={item} user={user} />
        <ListingSellerCard item={item} canReport={Boolean(user && isAccountVerified(user) && user.id !== item.seller.id)} />
        {canBuy && <ListingChat listingId={item.id} userId={user.id} />}
      </div>
      {item.listingType === 'sale' && <ChannelSellerReviews sellerId={item.seller.id} channel={item.sellerChannel} />}
    </div>
  );
}

function ListingPrice({ item, activeVariant }: { item: ListingItemDto; activeVariant: ListingVariantDto | undefined }) {
  if (item.listingType === 'donation') return <p className="text-heading font-bold text-donation">تبرع مجاني</p>;
  const priceAgorot = activeVariant?.variantPriceAgorot ?? item.priceAgorot;
  const discountPct =
    item.regularPriceAgorot !== null && item.regularPriceAgorot > priceAgorot
      ? computeDiscountPct(item.regularPriceAgorot, priceAgorot)
      : item.discountPct;
  return (
    <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="text-display font-bold text-ink"><Money agorot={priceAgorot} /></span>
      {item.regularPriceAgorot !== null && (
        <span className="text-body text-ink-muted line-through"><Money agorot={item.regularPriceAgorot} /></span>
      )}
      {discountPct !== null && discountPct > 0 && (
        <span className="rounded-full bg-accent px-2.5 py-0.5 text-micro font-bold text-white">
          خصم <bdi dir="ltr" className="tabular-nums">{discountPct}%</bdi>
        </span>
      )}
    </p>
  );
}

/** Trust badges, title, price and one line of size, condition and colour. */
function ListingHeadline({ item, activeVariant }: { item: ListingItemDto; activeVariant: ListingVariantDto | undefined }) {
  const hasMeasurements = Object.values(item.measurements).some((v) => typeof v === 'number' && v > 0);
  return (
    <div className="space-y-related">
      <div className="flex flex-wrap items-center gap-tight">
        <ChannelBadge channel={item.sellerChannel} listingType={item.listingType} serviceMode={item.serviceMode} />
        {item.seller.isVerifiedMerchant && <VerifiedMerchantBadge />}
        {(item.isInspected || activeVariant?.isInspected) && <InspectedProductBadge />}
      </div>
      <h1 id="listing-title" className="text-title font-bold tracking-tight text-balance text-ink sm:text-display">{item.titleAr}</h1>
      <ListingPrice item={item} activeVariant={activeVariant} />
      <p className="flex flex-wrap items-center gap-x-2 text-subhead text-ink-muted">
        <span>المقاس <bdi dir="ltr" className="font-semibold text-ink">{item.sizeLabel}</bdi></span>
        <span aria-hidden="true">·</span>
        <span>{CONDITION_META[item.condition]?.ar ?? item.condition}</span>
        <span aria-hidden="true">·</span>
        <span>{item.colorAr}</span>
        {hasMeasurements && (
          <a href="#measurements" className="ms-auto font-semibold text-ink underline underline-offset-4 lg:hidden">القياسات والحالة</a>
        )}
      </p>
    </div>
  );
}

/** Pickup, delivery and return rows, each with an icon. */
function ListingFacts({ item }: { item: ListingItemDto }) {
  return (
    <ul className="list-none divide-y divide-line border-y border-line p-0 text-caption text-ink">
      {item.fulfillmentOptions.includes('shop_pickup') && (
        <li className="flex items-center gap-group py-group"><Store className="size-5 shrink-0 text-ink-muted" aria-hidden="true" />{FULFILLMENT_LABELS_AR.shop_pickup}</li>
      )}
      {item.fulfillmentOptions.includes('courier_delivery') && (
        <li className="flex items-center gap-group py-group"><Truck className="size-5 shrink-0 text-ink-muted" aria-hidden="true" />توصيل عبر شركة معتمدة على حساب المشتري</li>
      )}
      {item.listingType !== 'donation' && (
        <li className="flex items-start gap-group py-group"><RotateCcw className="mt-0.5 size-5 shrink-0 text-ink-muted" aria-hidden="true" /><ReturnTerms channel={item.sellerChannel} /></li>
      )}
    </ul>
  );
}

function ListingSummary({ item, user }: { item: ListingItemDto; user: AuthUser | null }) {
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const variants = item.variants ?? [];
  const activeVariant = variants.find((v) => v.id === selectedVariantId) ?? variants[0];
  return (
    <section aria-labelledby="listing-title" className="space-y-cluster">
      <ListingHeadline item={item} activeVariant={activeVariant} />
      <ListingActions
        item={item}
        user={user}
        isOwnListing={user?.id === item.seller.id}
        activeVariant={activeVariant}
        onSelectVariant={setSelectedVariantId}
      />
      <p className="text-body text-ink whitespace-pre-line">{item.descriptionAr}</p>
      <ListingFacts item={item} />
      {user && isAccountVerified(user) && user.id !== item.seller.id && item.listingType === 'sale' && (
        <ListingSecondaryActions item={item} userId={user.id} activeVariant={activeVariant} />
      )}
    </section>
  );
}

function ListingActions({
  item,
  user,
  isOwnListing,
  activeVariant,
  onSelectVariant,
}: {
  item: ListingItemDto;
  user: AuthUser | null;
  isOwnListing: boolean;
  activeVariant: ListingVariantDto | undefined;
  onSelectVariant: (id: string) => void;
}) {
  if (!user || !isAccountVerified(user)) {
    const variants = item.variants ?? [];
    return (
      <div className="space-y-4">
        {item.listingType === 'sale' && variants.length > 1 && (
          <VariantPicker variants={variants} activeId={activeVariant?.id} onSelect={onSelectVariant} />
        )}
        <StickyActionBar>
          <Link to={SIGN_IN_AND_RETURN} className={buttonClass({ className: 'h-12' })}>
            <Lock className="size-4" aria-hidden="true" />
            {item.listingType === 'donation' ? 'سجّل الدخول لطلب القطعة' : 'سجّل الدخول للشراء'}
          </Link>
        </StickyActionBar>
      </div>
    );
  }
  if (item.listingType === 'donation') {
    const dest = isOwnListing ? '/donations?tab=mine' : `/donations?listingId=${encodeURIComponent(item.id)}`;
    return (
      <StickyActionBar>
        <Link to={dest} className={buttonClass({ className: 'h-12' })}>
          {isOwnListing ? 'إدارة طلبات التبرع' : 'طلب القطعة بخصوصية'}
        </Link>
      </StickyActionBar>
    );
  }
  if (isOwnListing) {
    return <Link to="/messages" className={buttonClass({ variant: 'secondary', fullWidthOnMobile: true })}>رسائل المشترين</Link>;
  }
  return <ListingBuyPanel item={item} userId={user.id} activeVariant={activeVariant} onSelectVariant={onSelectVariant} />;
}
