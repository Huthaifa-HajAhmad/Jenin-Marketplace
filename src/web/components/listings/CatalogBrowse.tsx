import { HeartHandshake, Lock, Search, SearchX, ShoppingBag, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS } from '@domain/listings/rules';
import { CatalogFilterSheet } from '@web/components/listings/CatalogFilterSheet';
import type { CatalogFilters } from '@web/components/listings/catalog-query';
import { ListingCard, ListingCardSkeleton } from '@web/components/listings/ListingCard';
import { Notice } from '@web/components/listings/Notice';
import { type CatalogBrowse } from '@web/components/listings/use-catalog-browse';
import { Button, buttonClass, Card, EmptyState, Input, Segmented } from '@web/components/ui';
import { SIGN_IN_AND_RETURN } from '@web/lib/return-path';

const CHANNEL_TABS = [
  { value: 'all', label: 'الكل' },
  { value: 'personal', label: 'أفراد' },
  { value: 'merchant', label: 'محلات' },
] as const;

const CATEGORY_OPTIONS = [
  { value: 'all', label: 'كل التصنيفات' },
  ...ALLOWED_CATEGORIES.map((id) => ({ value: id, label: CATEGORY_SPECS[id].labelAr })),
];

/** The search pill and the filter button on one row. */
export function CatalogSearchBar({ browse }: { browse: CatalogBrowse }) {
  const { catalog } = browse;
  return (
    <form onSubmit={browse.submitSearch} role="search" className="flex items-center gap-2">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
        <Input
          type="search"
          value={browse.searchInput}
          onChange={(e) => browse.changeSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              const q = e.currentTarget.value;
              browse.changeSearch(q);
              browse.updateFilters({ q });
            }
          }}
          placeholder="ابحث بالعربي أو الإنجليزي"
          aria-label="ابحث في سوق جنين للملابس"
          enterKeyHint="search"
          className="h-12 rounded-full ps-12 shadow-card ring-0 focus:ring-2"
        />
      </div>
      <CatalogFilterSheet
        filters={browse.filters}
        onChange={browse.updateFilters}
        preferred={browse.preferred}
        onPreferredChange={browse.setPreferred}
        priceRangeInvalid={browse.priceRangeInvalid}
        total={catalog.isLoading || catalog.isError || browse.priceRangeInvalid ? null : browse.total}
        onReset={browse.resetPanelFilters}
      />
    </form>
  );
}

/** Market sections, the donations link and the category chips. */
export function CatalogSections({ browse }: { browse: CatalogBrowse }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {!browse.sellerId && (
          <Segmented<CatalogFilters['sellerChannel']>
            mode="tabs"
            fullWidth
            label="أقسام السوق"
            options={CHANNEL_TABS}
            value={browse.filterState.sellerChannel}
            onChange={(sellerChannel) => browse.updateFilters({ sellerChannel })}
            className="min-w-0 flex-1 sm:max-w-md"
          />
        )}
        <Link
          to="/donations"
          className="ms-auto inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-2 text-subhead font-semibold text-donation no-underline transition-colors duration-150 hover:bg-donation-soft sm:px-3"
        >
          <HeartHandshake className="size-5" aria-hidden="true" />
          <span>تبرعات<span className="max-sm:sr-only"> خاصة</span></span>
        </Link>
      </div>
      <Segmented
        appearance="chips"
        label="التصنيفات"
        options={CATEGORY_OPTIONS}
        value={browse.filterState.category}
        onChange={(category) => browse.updateFilters({ category })}
        className="-mx-shell max-w-none px-shell max-sm:flex sm:mx-0 sm:max-w-full sm:px-0"
      />
    </>
  );
}

/** Chips for the active shop filter and the current search, with their actions. */
export function ActiveSearchChips({ browse }: { browse: CatalogBrowse }) {
  const { sellerId, filters } = browse;
  const hasSavable = Boolean(filters.q || filters.category !== 'all' || filters.area.trim() || filters.maxPrice.trim());
  if (!sellerId && !hasSavable) return null;
  const shopName = sellerId ? browse.items[0]?.seller.displayName : undefined;
  const saveParams = new URLSearchParams();
  if (filters.q) saveParams.set('q', filters.q);
  if (filters.category !== 'all') saveParams.set('category', filters.category);
  if (filters.area.trim()) saveParams.set('area', filters.area.trim());
  if (filters.maxPrice.trim()) saveParams.set('maxPrice', filters.maxPrice.trim());
  return (
    <div className="flex flex-wrap items-center gap-2 text-caption">
      {sellerId && (
        <span className="inline-flex h-9 items-center gap-1 rounded-full bg-accent-soft ps-3.5 pe-1 font-semibold text-accent">
          {shopName ? <>عروض {shopName}</> : 'عروض هذا المحل'}
          <button type="button" onClick={browse.clearShop} aria-label="إزالة تصفية المحل" className="flex size-7 items-center justify-center rounded-full hover:bg-accent/10">
            <X className="size-4" aria-hidden="true" />
          </button>
        </span>
      )}
      {hasSavable && (
        <Link className="inline-flex min-h-11 items-center rounded-full bg-surface px-3.5 font-semibold text-ink no-underline ring-1 ring-inset ring-line" to={`/favorites?${saveParams.toString()}`}>
          حفظ البحث
        </Link>
      )}
      {filters.q && (
        <button type="button" onClick={browse.clearSearch} className="inline-flex min-h-11 items-center rounded-full px-3.5 font-semibold text-ink-muted hover:bg-sunken hover:text-ink">
          مسح البحث
        </button>
      )}
    </div>
  );
}

function CatalogProblem({ browse }: { browse: CatalogBrowse }) {
  const { catalog } = browse;
  if (catalog.isError) {
    return (catalog.error as { status?: number }).status === 403 ? (
      <EmptyState icon={Lock} title="الدخول بدعوة للمشتركين" action={<Link to={SIGN_IN_AND_RETURN} className={buttonClass()}>سجّل الدخول للمتابعة</Link>} />
    ) : (
      <Card className="space-y-3">
        <Notice tone="error">{catalog.error.message}</Notice>
        <Button variant="secondary" onClick={() => void catalog.refetch()}>إعادة المحاولة</Button>
      </Card>
    );
  }
  if (catalog.isLoading || browse.items.length > 0 || browse.isCheckingMarket) return null;
  if (browse.priceRangeInvalid) {
    return (
      <Card className="space-y-3">
        <Notice tone="error">أقل سعر يجب ألا يتجاوز أعلى سعر.</Notice>
        <Button variant="secondary" onClick={browse.resetPanelFilters}>مسح التصفية</Button>
      </Card>
    );
  }
  return browse.canClearToRevealItems ? (
    <EmptyState icon={SearchX} title="لا توجد قطع مطابقة" action={<Button onClick={browse.clearAll}>مسح البحث والتصفية</Button>} />
  ) : (
    <EmptyState icon={ShoppingBag} title="لا توجد قطع معروضة حالياً" action={<Link to="/sell" className={buttonClass()}>أضف أول قطعة</Link>} />
  );
}

/** The card grid, with skeletons while loading, an empty or error state, and "show more". */
export function CatalogResults({ browse }: { browse: CatalogBrowse }) {
  const { catalog } = browse;
  return (
    <section aria-live="polite" aria-busy={catalog.isLoading} aria-label="القطع المعروضة" className="space-y-cluster">
      <CatalogProblem browse={browse} />
      <div className="grid grid-cols-2 gap-x-group gap-y-section sm:grid-cols-3 sm:gap-x-cluster lg:grid-cols-4">
        {catalog.isLoading
          ? Array.from({ length: 8 }, (_, index) => <ListingCardSkeleton key={index} />)
          : browse.items.map((item) => <ListingCard key={item.id} item={item} />)}
      </div>
      {catalog.hasNextPage && !browse.priceRangeInvalid && (
        <div className="flex justify-center">
          <Button variant="secondary" fullWidthOnMobile disabled={catalog.isFetchingNextPage} onClick={() => void catalog.fetchNextPage()}>
            {catalog.isFetchingNextPage ? 'جاري التحميل...' : 'عرض المزيد'}
          </Button>
        </div>
      )}
    </section>
  );
}
