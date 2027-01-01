import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Lock, PackageSearch } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { FavoriteButton } from '@web/components/FavoriteButton';
import { ChannelSellerReviews } from '@web/components/listings/ChannelSellerReviews';
import { ListingBuyPanel, ListingSecondaryActions } from '@web/components/listings/ListingBuyPanel';
import { ListingGallery } from '@web/components/listings/ListingGallery';
import { ListingHeadline } from '@web/components/listings/ListingHeadline';
import { ListingInfoSections } from '@web/components/listings/ListingInfoSections';
import { ListingMeasurements } from '@web/components/listings/ListingMeasurements';
import { ListingSellerCard } from '@web/components/listings/ListingSellerCard';
import { PHOTO_BUTTON } from '@web/components/listings/photo-button';
import { ShareButton } from '@web/components/listings/ShareButton';
import { StickyActionBar } from '@web/components/listings/StickyActionBar';
import { VariantPicker } from '@web/components/listings/VariantPicker';
import { ListingChat } from '@web/components/messages/ListingChat';
import { Skeleton } from '@web/components/ui/shadcn/skeleton';
import { buttonClass, EmptyState } from '@web/components/ui';
import { fetchListingById, isAccountVerified, type AuthUser, type ListingItemDto, type ListingVariantDto } from '@web/lib/api';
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

function ListingSummary({ item, user }: { item: ListingItemDto; user: AuthUser | null }) {
  const variants = item.variants ?? [];
  // Opens on a size that can be bought. It is chosen once, so a later stock refresh never swaps the size under the buyer.
  const [selectedVariantId, setSelectedVariantId] = useState(() => variants.find((v) => v.availableStock > 0)?.id);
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
      <ListingInfoSections item={item} />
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
    return (
      <div className="space-y-cluster">
        {item.listingType === 'sale' && activeVariant && (
          <VariantPicker isShop={item.sellerChannel === 'merchant'} variants={item.variants ?? []} active={activeVariant} onSelect={onSelectVariant} />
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
