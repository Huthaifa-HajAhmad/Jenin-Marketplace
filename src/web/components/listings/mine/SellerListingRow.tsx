import { Archive, Ellipsis, PackageCheck, Pencil, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ChannelBadge } from '@web/components/Badges';
import { ListingEditPanel } from '@web/components/listings/mine/ListingEditPanel';
import { ListingStatusBadge } from '@web/components/listings/mine/ListingStatusBadge';
import { OutsideSaleForm } from '@web/components/listings/mine/OutsideSaleForm';
import { useSellerListingActions, type SellerListingActions } from '@web/components/listings/mine/use-seller-listing-actions';
import { Notice } from '@web/components/listings/Notice';
import { Button, buttonClass, Card, Money } from '@web/components/ui';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@web/components/ui/shadcn/dropdown-menu';
import type { SellerOwnListingDto } from '@web/lib/api';

type Variant = NonNullable<SellerOwnListingDto['variants']>[number];

/** Published, but nothing is left: neither on the shelf nor held for an order. */
export function isSoldOut(listing: SellerOwnListingDto): boolean {
  const variants = listing.variants ?? [];
  return listing.moderationStatus === 'active' && variants.length > 0 && variants.every((v) => v.physicalStock === 0);
}

function VariantStock({ variants }: { variants: readonly Variant[] }) {
  return (
    <p className="text-caption text-ink-muted">
      {variants.map((v) => (
        <span key={v.id} className="me-3 inline-block">
          <bdi dir="ltr">{v.sizeLabel}</bdi>: متاح <bdi dir="ltr" className="tabular-nums">{v.availableStock}/{v.physicalStock}</bdi>
        </span>
      ))}
    </p>
  );
}

function ListingSummary({ listing, variants }: { listing: SellerOwnListingDto; variants: readonly Variant[] }) {
  return (
    <div className="flex gap-3">
      {listing.thumbUrl && (
        <img src={listing.thumbUrl} alt="" className="size-16 shrink-0 rounded-tile object-cover outline outline-1 -outline-offset-1 outline-black/10" />
      )}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/items/${listing.id}`} className="text-subhead font-bold text-ink no-underline hover:underline">{listing.titleAr}</Link>
          <ListingStatusBadge listing={listing} isSoldOut={isSoldOut(listing)} />
          <ChannelBadge channel={listing.sellerChannel} listingType={listing.listingType} serviceMode={listing.serviceMode} />
        </div>
        {listing.listingType === 'sale' ? (
          <p className="text-caption text-ink-muted">
            السعر <Money agorot={listing.priceAgorot} /> · صافي ربحك <Money agorot={listing.expectedProceedsAgorot} showDecimals />
          </p>
        ) : (
          <p className="text-caption text-ink-muted">تبرع مجاني</p>
        )}
        {variants.length > 0 && !isSoldOut(listing) && <VariantStock variants={variants} />}
        {listing.moderationStatus === 'pending_review' && (
          <p className="text-caption font-medium text-brand">
            {listing.serviceMode === 'managed' && !listing.managedIntakeAt
              ? 'الخطوة التالية: سلّم القطعة في محل السوق بجنين لنفحصها ونصوّرها وننشرها لك.'
              : 'استلمنا إعلانك وهو قيد المراجعة. سنخبرك عند نشره أو إذا احتاج تعديلاً.'}
          </p>
        )}
        {listing.moderationNote && <p className="text-caption text-accent">ملاحظة الإدارة: {listing.moderationNote}</p>}
      </div>
    </div>
  );
}

/**
 * Live listings (published or waiting for review) can be edited, marked as sold
 * elsewhere and withdrawn. Renewal is free unless the listing was rejected or
 * archived for any reason other than expiring.
 */
function ListingActions({ listing, hasStock, actions: { panel, toggle, renew } }: {
  listing: SellerOwnListingDto;
  hasStock: boolean;
  actions: SellerListingActions;
}) {
  const soldOut = isSoldOut(listing);
  const isLive = !soldOut && (listing.moderationStatus === 'active' || listing.moderationStatus === 'pending_review');
  const canRenew =
    !soldOut &&
    (listing.moderationStatus === 'active' ||
      (listing.moderationStatus === 'archived' && listing.archiveReason === 'expired'));
  if (!isLive && !canRenew) return null;
  return (
    <div className="flex flex-wrap gap-related">
      {isLive && (
        <Button size="sm" variant="secondary" aria-expanded={panel === 'edit'} onClick={() => toggle('edit')}>
          <Pencil className="size-4" aria-hidden="true" />تعديل
        </Button>
      )}
      {canRenew && (
        <Button size="sm" variant="tonal" disabled={renew.isPending} onClick={() => renew.mutate()}>
          <RefreshCw className="size-4" aria-hidden="true" />تجديد مجاني
        </Button>
      )}
      {isLive && <MoreActions title={listing.titleAr} hasStock={hasStock && listing.listingType !== 'donation'} toggle={toggle} />}
    </div>
  );
}

/** The two ways to take a listing down, in a menu because sellers need them far less often than editing. */
function MoreActions({ title, hasStock, toggle }: { title: string; hasStock: boolean; toggle: SellerListingActions['toggle'] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`المزيد: ${title}`} className={buttonClass({ variant: 'ghost', size: 'sm', className: 'ms-auto w-11 px-0' })}>
        <Ellipsis className="size-5" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {hasStock && (
          <DropdownMenuItem onSelect={() => toggle('outside')}>
            <PackageCheck aria-hidden="true" />تم البيع خارج التطبيق
          </DropdownMenuItem>
        )}
        <DropdownMenuItem variant="danger" onSelect={() => toggle('withdraw')}>
          <Archive aria-hidden="true" />سحب الإعلان
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WithdrawConfirm({ actions: { withdraw, close } }: { actions: SellerListingActions }) {
  return (
    <div className="space-y-3 border-t border-line pt-4">
      <p className="text-body text-ink">سيختفي الإعلان من التصفح ولن تستطيع تجديده.</p>
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Button variant="danger" disabled={withdraw.isPending} onClick={() => withdraw.mutate()}>تأكيد السحب</Button>
        <Button variant="secondary" disabled={withdraw.isPending} onClick={close}>تراجع</Button>
      </div>
    </div>
  );
}

/** One of the seller's listings with its actions; each action opens below the row. */
export function SellerListingRow({
  listing,
  highlighted = false,
}: {
  listing: SellerOwnListingDto;
  highlighted?: boolean;
}) {
  const actions = useSellerListingActions(listing);
  const { panel, close, notice, error } = actions;
  const variants = listing.variants ?? [];
  const hasStock = variants.some((v) => v.availableStock > 0);

  return (
    <Card as="article" id={`seller-listing-${listing.id}`} className={`space-y-group ${highlighted ? 'ring-2 ring-brand' : ''}`}>
      <ListingSummary listing={listing} variants={variants} />
      <ListingActions listing={listing} hasStock={hasStock} actions={actions} />

      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      {panel === 'edit' && <ListingEditPanel listing={listing} onClose={close} />}
      {panel === 'outside' && <OutsideSaleForm variants={variants} onClose={close} />}
      {panel === 'withdraw' && <WithdrawConfirm actions={actions} />}
    </Card>
  );
}
