import { useState } from 'react';
import { Gift, MapPin, Search, ShieldCheck } from 'lucide-react';
import {
  DONATION_STATUS_LABELS_AR,
  type DonationFulfillmentMethod,
} from '@domain/donations/rules';
import { CATEGORY_SPECS, CONDITION_META, type AllowedCategory } from '@domain/listings/rules';
import { Money } from '@web/components/Badges';
import type { DonationDiscoveryItemDto } from '@web/lib/donation-api';

interface DonationDiscoverySectionProps {
  items: DonationDiscoveryItemDto[];
  focusedItem: DonationDiscoveryItemDto | null;
  searchQuery: string;
  selectedCategory: string;
  isLoading: boolean;
  isSubmitting: boolean;
  onSearchChange: (q: string) => void;
  onCategoryChange: (cat: string) => void;
  onSelectListing: (listingId: string | null) => void;
  onSubmitRequest: (
    listingId: string,
    payload: {
      fulfillmentMethod: DonationFulfillmentMethod;
      deliveryArea?: string;
      noteAr?: string;
    },
  ) => void;
}

export function DonationDiscoverySection({
  items,
  focusedItem,
  searchQuery,
  selectedCategory,
  isLoading,
  isSubmitting,
  onSearchChange,
  onCategoryChange,
  onSelectListing,
  onSubmitRequest,
}: DonationDiscoverySectionProps) {
  const [fulfillmentMethod, setFulfillmentMethod] =
    useState<DonationFulfillmentMethod>('shop_pickup');
  const [deliveryArea, setDeliveryArea] = useState('جنين');
  const [noteAr, setNoteAr] = useState('');

  const supportsPickup = focusedItem?.fulfillmentOptions.includes('shop_pickup') ?? true;
  const supportsDelivery = focusedItem?.fulfillmentOptions.includes('courier_delivery') ?? false;
  const effectiveMethod: DonationFulfillmentMethod =
    fulfillmentMethod === 'recipient_paid_delivery' && supportsDelivery
      ? 'recipient_paid_delivery'
      : supportsPickup
        ? 'shop_pickup'
        : 'recipient_paid_delivery';

  function handleRequestSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!focusedItem) return;
    onSubmitRequest(focusedItem.id, {
      fulfillmentMethod: effectiveMethod,
      deliveryArea: effectiveMethod === 'recipient_paid_delivery' ? deliveryArea : undefined,
      noteAr: noteAr.trim() || undefined,
    });
    setNoteAr('');
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-3 rounded-2xl border border-stone-200 bg-white p-4 sm:grid-cols-3">
        <label className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="ابحث في التبرعات المتاحة (مثلاً: معطف، أطفال، قميص)..."
            className="w-full rounded-xl border border-stone-300 py-2 pr-9 pl-3 text-sm focus:border-emerald-600 focus:outline-none"
          />
        </label>
        <select
          aria-label="تصفية حسب الفئة"
          value={selectedCategory}
          onChange={(e) => onCategoryChange(e.target.value)}
          className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
        >
          <option value="">كل الفئات</option>
          {Object.values(CATEGORY_SPECS).map((spec) => (
            <option key={spec.id} value={spec.id}>
              {spec.labelAr}
            </option>
          ))}
        </select>
      </div>

      {focusedItem && (
        <section
          aria-label="نموذج طلب التبرع الخاص"
          className="rounded-2xl border-2 border-emerald-600 bg-emerald-50/40 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                <Gift className="h-4 w-4" />
                <span>تبرع مجاني • بدون عمولة (₪0)</span>
              </div>
              <h2 className="text-lg font-bold text-stone-900">{focusedItem.titleAr}</h2>
              <p className="text-sm text-stone-600">
                {CONDITION_META[focusedItem.condition]?.ar ?? focusedItem.condition} • المقاس:{' '}
                {focusedItem.sizeLabel} • اللون: {focusedItem.colorAr} • {focusedItem.area}
              </p>
              <p className="text-sm text-stone-700">{focusedItem.descriptionAr}</p>
            </div>
            <button
              type="button"
              onClick={() => onSelectListing(null)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              إغلاق
            </button>
          </div>

          {focusedItem.isOwnListing ? (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              هذه القطعة من تبرعاتك. يمكنك مراجعة الطلبات الخاصة من تبويب «تبرعاتي وطلباتي».
            </p>
          ) : focusedItem.myRequest &&
            (focusedItem.myRequest.status === 'pending' ||
              focusedItem.myRequest.status === 'selected') ? (
            <div className="rounded-xl bg-white p-3 text-sm text-emerald-900 border border-emerald-200">
              حالة طلبك الخاص:{' '}
              <strong>{DONATION_STATUS_LABELS_AR[focusedItem.myRequest.status]}</strong>
            </div>
          ) : (
            <form onSubmit={handleRequestSubmit} className="space-y-4 rounded-xl bg-white p-4">
              <div className="space-y-2">
                <p className="text-sm font-semibold text-stone-800">اختر طريقة الاستلام:</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {supportsPickup && (
                    <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-stone-200 p-3 text-sm">
                      <input
                        type="radio"
                        name="donationFulfillment"
                        value="shop_pickup"
                        checked={effectiveMethod === 'shop_pickup'}
                        onChange={() => setFulfillmentMethod('shop_pickup')}
                        className="mt-1"
                      />
                      <div>
                        <div className="font-semibold text-stone-900">استلام مجاني من المحل</div>
                        <div className="text-xs text-emerald-700">
                          القطعة مجانية والاستلام مجاني (<Money agorot={0} />)
                        </div>
                      </div>
                    </label>
                  )}
                  {supportsDelivery && (
                    <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-stone-200 p-3 text-sm">
                      <input
                        type="radio"
                        name="donationFulfillment"
                        value="recipient_paid_delivery"
                        checked={effectiveMethod === 'recipient_paid_delivery'}
                        onChange={() => setFulfillmentMethod('recipient_paid_delivery')}
                        className="mt-1"
                      />
                      <div>
                        <div className="font-semibold text-stone-900">توصيل على حساب المستلم</div>
                        <div className="text-xs text-stone-600">
                          القطعة مجانية (₪0) • أجرة التوصيل:{' '}
                          <Money agorot={focusedItem.quotedDeliveryFeeAgorot} />
                        </div>
                      </div>
                    </label>
                  )}
                </div>
              </div>

              {effectiveMethod === 'recipient_paid_delivery' && (
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    منطقة التوصيل (جنين أو القرى المجاورة)
                  </label>
                  <input
                    type="text"
                    value={deliveryArea}
                    onChange={(e) => setDeliveryArea(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  ملاحظة تنسيق خاصة (اختيارية — لا يُطلب تبرير علني للحاجة، ويُمنع كتابة أرقام هاتف)
                </label>
                <textarea
                  rows={2}
                  value={noteAr}
                  onChange={(e) => setNoteAr(e.target.value)}
                  placeholder="مثلاً: الوقت المناسب للاستلام..."
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-stone-600">
                  <ShieldCheck className="h-4 w-4 text-emerald-700" />
                  طلبك سري تماماً ويصل للمتبرع فقط بدون قوائم علنية.
                </span>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {isSubmitting ? 'جاري الإرسال...' : 'إرسال طلب تبرع خاص'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {isLoading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          جاري تحميل التبرعات المتاحة...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">
          لا توجد قطع تبرع متاحة مطابقة حالياً.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <article
              key={item.id}
              className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
            >
              <div className="space-y-2">
                {item.photos[0] && (
                  <img
                    src={item.photos[0].thumbUrl}
                    alt={item.titleAr}
                    className="h-40 w-full rounded-xl object-cover"
                  />
                )}
                <div className="flex items-center justify-between text-xs">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800">
                    تبرع مجاني • ₪0
                  </span>
                  <span className="text-stone-500">
                    {CATEGORY_SPECS[item.category as AllowedCategory]?.labelAr ?? item.category}
                  </span>
                </div>
                <h3 className="font-bold text-stone-900">{item.titleAr}</h3>
                <p className="text-xs text-stone-600">
                  المقاس: {item.sizeLabel} • اللون: {item.colorAr} •{' '}
                  {CONDITION_META[item.condition]?.ar ?? item.condition}
                </p>
                <p className="inline-flex items-center gap-1 text-xs text-stone-500">
                  <MapPin className="h-3.5 w-3.5" />
                  <span>{item.area}</span>
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-stone-100">
                {item.isOwnListing ? (
                  <span className="text-xs font-medium text-stone-500">تبرع منشور بواسطتك</span>
                ) : item.myRequest ? (
                  <span className="text-xs font-semibold text-emerald-700">
                    {DONATION_STATUS_LABELS_AR[item.myRequest.status]}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectListing(item.id)}
                    className="w-full rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    طلب التبرع بسرية
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
