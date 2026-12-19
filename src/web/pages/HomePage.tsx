import { rankByPreference } from '@domain/listings/preference';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Search, SlidersHorizontal } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ALLOWED_CATEGORIES, CATEGORY_SPECS, CONDITION_GRADES, CONDITION_META } from '@domain/listings/rules';
import { ChannelBadge, InspectedProductBadge, Money, VerifiedMerchantBadge } from '@web/components/Badges';
import { fetchListings } from '@web/lib/api';

type ChannelTab = 'all' | 'personal' | 'merchant';

export function HomePage() {
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [channelTab, setChannelTab] = useState<ChannelTab>('all');
  const [category, setCategory] = useState<string>('all');
  const [condition, setCondition] = useState<string>('all');
  const [area, setArea] = useState<string>('');
  const [minPrice, setMinPrice] = useState<string>('');
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [inspectedOnly, setInspectedOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const queryParams = {
    q: appliedSearch,
    category,
    sellerChannel: channelTab === 'personal' || channelTab === 'merchant' ? channelTab : 'all',
    listingType: 'sale',
    condition,
    area,
    minPrice,
    maxPrice,
    inspectedOnly,
  };

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['listings', queryParams],
    queryFn: () => fetchListings(queryParams),
  });

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput);
  };

  const [preferred, setPreferred] = useState('');
  const items = rankByPreference(data?.items ?? [], preferred);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-3 sm:p-6">
        <div className="max-w-3xl max-sm:flex max-sm:items-center max-sm:justify-between sm:space-y-2">
          <h1 className="m-0 text-base sm:text-3xl font-bold text-[#1b211d]">
            <span className="hidden sm:inline">أهلاً وسهلاً فيك في سوق جنين للملابس</span>
            <span className="sm:hidden">تصفّح الملابس</span>
          </h1>
          <p className="m-0 text-sm sm:text-base text-[#4c5750]">
            <span className="hidden sm:inline">تصفّح القطع الشخصية وعروض المحلات بدون حساب. التبرعات مجانية وتتطلب توثيق الهاتف.</span>
            {' '}<Link to="/donations" className="font-semibold text-[#295b42] underline">تبرعات خاصة</Link>
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="mt-2 sm:mt-4 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4c5750]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                if (e.target.value === '') setAppliedSearch('');
              }}
              placeholder="ابحث بالعربي أو الإنجليزي"
              aria-label="ابحث في سوق جنين للملابس"
              className="w-full rounded-xl border border-[#c9c1b0] bg-[#faf8f4] py-2.5 ps-10 pe-3 text-sm text-[#1b211d] placeholder:text-[#4c5750]"
            />
          </div>
          <div className="flex gap-2 max-sm:[&>button]:flex-1 max-sm:[&>button]:justify-center">
            <button
              type="submit"
              className="rounded-xl bg-[#295b42] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1f4733]"
            >
              بحث
            </button>
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#c9c1b0] bg-[#ffffff] px-3.5 py-2.5 text-sm font-medium text-[#1b211d] hover:bg-[#f2ede3]"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>تصفية</span>
            </button>
          </div>
        </form>

        <div className="mt-2 sm:mt-4 flex items-center gap-1 sm:gap-2" role="tablist" aria-label="أقسام السوق">
          {(
            [
              { id: 'all', label: 'الكل' },
              { id: 'personal', label: 'أفراد وإعادة بيع' },
              { id: 'merchant', label: <>عروض المحلات <bdi dir="ltr" className="whitespace-nowrap">١٥٪+</bdi></> },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={channelTab === tab.id}
              onClick={() => setChannelTab(tab.id)}
              className={`rounded-full px-2 sm:px-3.5 py-1.5 text-xs sm:text-sm font-medium transition-colors ${
                channelTab === tab.id
                  ? 'bg-[#295b42] text-white'
                  : 'border border-[#e4dfd4] bg-[#faf8f4] text-[#4c5750] hover:bg-[#f2ede3]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium ${
              category === 'all'
                ? 'bg-[#1b211d] text-white'
                : 'border border-[#e4dfd4] bg-[#ffffff] text-[#4c5750] hover:bg-[#f2ede3]'
            }`}
          >
            كل التصنيفات
          </button>
          {ALLOWED_CATEGORIES.map((catId) => (
            <button
              key={catId}
              type="button"
              onClick={() => setCategory(catId)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium ${
                category === catId
                  ? 'bg-[#1b211d] text-white'
                  : 'border border-[#e4dfd4] bg-[#ffffff] text-[#4c5750] hover:bg-[#f2ede3]'
              }`}
            >
              {CATEGORY_SPECS[catId].labelAr}
            </button>
          ))}
        </div>

        {showFilters && (
          <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="flex flex-col gap-1 text-xs font-medium text-[#4c5750]">
              <span>الحالة</span>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-2 text-sm text-[#1b211d]"
              >
                <option value="all">جميع الحالات</option>
                {CONDITION_GRADES.map((g) => (
                  <option key={g} value={g}>
                    {CONDITION_META[g].ar}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-[#4c5750]">
              <span>المنطقة</span>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="مثال: قباطية، جنين"
                className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-2 text-sm text-[#1b211d]"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-[#4c5750]">
              <span>أقل سعر (₪)</span>
              <input
                type="text"
                inputMode="decimal"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="٠ أو 20"
                className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-2 text-sm text-[#1b211d]"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-[#4c5750]">
              <span>أعلى سعر (₪)</span>
              <input
                type="text"
                inputMode="decimal"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="٢٠٠ أو 200"
                className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-2 text-sm text-[#1b211d]"
              />
            </label>

            <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium text-[#1b211d]">
              <input
                type="checkbox"
                checked={inspectedOnly}
                onChange={(e) => setInspectedOnly(e.target.checked)}
                className="h-4 w-4 accent-[#1d5b79]"
              />
              <span>منتج مفحوص فقط</span>
            </label>
          </div>
        )}
      </section>

      <section aria-live="polite" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#4c5750]">
          <span>
            {isLoading ? 'جاري تحميل القطع...' : `النتائج المتاحة: ${data?.total ?? 0}`}
          </span>
          {category === 'all' && (
            <select
              aria-label="ترتيب القطع حسب التفضيل"
              className="max-w-[55%] rounded-lg border border-[#e4dfd4] bg-white p-2"
              value={preferred}
              onChange={event => setPreferred(event.target.value)}
            >
              <option value="">الأحدث أولاً</option>
              {ALLOWED_CATEGORIES.map(id => (
                <option key={id} value={id}>{CATEGORY_SPECS[id].labelAr} أولاً</option>
              ))}
            </select>
          )}
          {appliedSearch && (
            <Link className="text-xs font-medium text-[#295b42] underline"
              to={`/notifications?q=${encodeURIComponent(appliedSearch)}`}>حفظ البحث</Link>
          )}
          {appliedSearch && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setAppliedSearch('');
              }}
              className="text-xs font-medium text-[#295b42] underline"
            >
              مسح البحث
            </button>
          )}
        </div>

        {isError && (
          <div className="rounded-xl border border-[#b4532e]/40 bg-[#fceee8] p-4 text-sm text-(--accent-terracotta)">
            {(error as Error).message}
          </div>
        )}

        {!isLoading && items.length === 0 && (
          <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-8 text-center space-y-2">
            <p className="m-0 text-base font-semibold text-[#1b211d]">لا توجد قطع مطابقة حالياً</p>
            <p className="m-0 text-sm text-[#4c5750]">
              جرّب البحث بكلمة أخرى أو أزل بعض المرشحات، أو أضف قطعتك الأولى مجاناً.
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <Link
              key={item.id}
              to={`/items/${item.id}`}
              className="group flex flex-col overflow-hidden rounded-2xl border border-[#e4dfd4] bg-[#ffffff] text-inherit no-underline transition-colors hover:border-[#295b42]/50"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#f2ede3]">
                {item.photos[0] ? (
                  <img
                    src={item.photos[0].thumbUrl}
                    alt={item.titleAr}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-[#4c5750]">
                    لا توجد صورة
                  </div>
                )}
                <div className="absolute top-2.5 start-2.5 flex flex-wrap gap-1.5">
                  <ChannelBadge
                    channel={item.sellerChannel}
                    listingType={item.listingType}
                    serviceMode={item.serviceMode}
                  />
                </div>
                {item.discountPct !== null && (
                  <span className="absolute top-2.5 end-2.5 rounded-full bg-[#b4532e] px-2.5 py-0.5 text-xs font-bold text-white">
                    خصم <bdi dir="ltr">{item.discountPct}%</bdi>
                  </span>
                )}
              </div>

              <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                <div className="space-y-1.5">
                  <h2 className="m-0 text-base font-bold text-[#1b211d] line-clamp-1">{item.titleAr}</h2>
                  <p className="m-0 text-xs text-[#4c5750]">
                    {CONDITION_META[item.condition]?.ar ?? item.condition} • المقاس:{' '}
                    <bdi dir="ltr" className="font-semibold text-[#1b211d]">
                      {item.sizeLabel}
                    </bdi>{' '}
                    • {item.colorAr}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {item.seller.isVerifiedMerchant && <VerifiedMerchantBadge />}
                    {item.isInspected && <InspectedProductBadge />}
                  </div>
                </div>

                <div className="flex items-end justify-between border-t border-[#e4dfd4] pt-3">
                  <div>
                    {item.listingType === 'donation' ? (
                      <span className="text-base font-bold text-[#6b4e71]">مجاني للتبرع</span>
                    ) : (
                      <div className="flex items-baseline gap-2">
                        <span className="text-lg font-bold text-[#1b211d]">
                          <Money agorot={item.priceAgorot} />
                        </span>
                        {item.regularPriceAgorot !== null && (
                          <span className="text-xs text-[#4c5750] line-through">
                            <Money agorot={item.regularPriceAgorot} />
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 text-xs text-[#4c5750]">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{item.area}</span>
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
