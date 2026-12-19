import { SellerOffer } from '@web/components/SellerOffer';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, RefreshCw, Store, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ChannelBadge, Money } from '@web/components/Badges';
import {
  cancelSellerOrder,
  confirmInspection,
  confirmSellerOrder,
  fetchMe,
  fetchMyListings,
  fetchOffersMine,
  fetchSellerInspections,
  fetchSellerOrders,
  recordOutsideSale,
  renewListing,
  submitMerchantApplication,
} from '@web/lib/api';
import {
  INSPECTION_STATUS_LABELS_AR,
  ORDER_STATUS_LABELS_AR,
  labelOrFallback,
} from '@web/lib/formatters';

export function MyListingsPage() {
  const qc = useQueryClient();
  const { data: meData } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const user = meData?.user ?? null;
  const userId = user?.id ?? null;

  const { data: listData, isLoading } = useQuery({
    queryKey: ['my-listings', userId],
    queryFn: fetchMyListings,
    enabled: Boolean(user?.phoneVerified),
  });
  const { data: sellerInspections } = useQuery({
    queryKey: ['seller-inspections', userId],
    queryFn: fetchSellerInspections,
    enabled: Boolean(user?.phoneVerified),
  });
  const { data: offersData } = useQuery({
    queryKey: ['my-offers', userId],
    queryFn: fetchOffersMine,
    enabled: Boolean(user?.phoneVerified),
  });
  const { data: sellerOrders } = useQuery({
    queryKey: ['seller-orders', userId],
    queryFn: fetchSellerOrders,
    enabled: Boolean(user?.phoneVerified),
  });

  const [shopName, setShopName] = useState('');
  const [area, setArea] = useState('جنين');
  const [proofNote, setProofNote] = useState('');
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const merchantAppMutation = useMutation({
    mutationFn: () => submitMerchantApplication({ shopName, area, proofNote }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['me'] });
      setShopName('');
      setProofNote('');
    },
  });

  const outsideSaleMutation = useMutation({
    mutationFn: (variantId: string) => recordOutsideSale(variantId, 1),
    onSuccess: () => {
      setActionNotice('تم خصم وحدة واحدة (تم البيع خارج التطبيق).');
      qc.invalidateQueries({ queryKey: ['my-listings'] });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
    onError: (err) => setActionNotice((err as Error).message),
  });

  const renewMutation = useMutation({
    mutationFn: (listingId: string) => renewListing(listingId, true),
    onSuccess: () => {
      setActionNotice('تم تجديد الإعلان مجاناً بعد تأكيد التوفر.');
      qc.invalidateQueries({ queryKey: ['my-listings'] });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
    onError: (err) => setActionNotice((err as Error).message),
  });

  const confirmInspectionMutation = useMutation({
    mutationFn: confirmInspection,
    onSuccess: () => {
      setActionNotice('تم تأكيد طلب الفحص وحجز القطعة للمشتري.');
      qc.invalidateQueries({ queryKey: ['seller-inspections'] });
      qc.invalidateQueries({ queryKey: ['my-listings'] });
    },
    onError: (err) => setActionNotice((err as Error).message),
  });

  const confirmOrderMutation = useMutation({
    mutationFn: confirmSellerOrder,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['seller-orders'] }),
  });

  const cancelOrderMutation = useMutation({
    mutationFn: (orderId: string) => cancelSellerOrder(orderId, 'اعتذار البائع قبل التسليم'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['seller-orders'] });
      qc.invalidateQueries({ queryKey: ['my-listings'] });
    },
  });

  if (!user?.phoneVerified) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-6 space-y-3">
        <h1 className="m-0 text-lg font-bold">سجّل الدخول لعرض إعلاناتك</h1>
        <Link to="/auth" className="text-sm font-semibold text-[#295b42] underline">
          توثيق رقم الهاتف
        </Link>
      </div>
    );
  }

  const items = listData?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-bold text-[#1b211d]">إعلاناتي وحالة الاعتماد</h1>
        <div className="flex items-center gap-2">
          <Link
            to="/statement"
            className="rounded-xl border border-[#c9c1b0] bg-[#ffffff] px-4 py-2 text-sm font-semibold text-[#1b211d] no-underline hover:bg-[#f2ede3]"
          >
            كشف الحساب
          </Link>
          <Link
            to="/sell"
            className="rounded-xl bg-[#295b42] px-4 py-2 text-sm font-semibold text-white no-underline hover:bg-[#1f4733]"
          >
            + قطعة جديدة
          </Link>
        </div>
      </div>

      {!user.isApprovedMerchant && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
          <div className="flex items-center gap-2 text-base font-bold text-[#1b211d]">
            <Store className="h-5 w-5 text-(--accent-terracotta)" aria-hidden="true" />
            <span>تقديم طلب توثيق محل (عروض وتصفيات)</span>
          </div>
          {user.merchantApplicationStatus === 'pending' ? (
            <p className="m-0 text-sm text-[#295b42]">
              طلبك لتوثيق المحل ({user.shopName}) قيد المراجعة الإدارية حالياً.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                aria-label="اسم المحل بالمنصة"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="اسم المحل بالمنصة"
                className="rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
              />
              <input
                type="text"
                aria-label="عنوان / منطقة المحل"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="عنوان / منطقة المحل"
                className="rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  aria-label="وصف المحل أو إثبات النشاط"
                  value={proofNote}
                  onChange={(e) => setProofNote(e.target.value)}
                  placeholder="وصف المحل أو إثبات النشاط"
                  className="min-w-0 flex-1 rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={merchantAppMutation.isPending || shopName.trim().length < 2 || proofNote.trim().length < 5}
                  onClick={() => merchantAppMutation.mutate()}
                  className="rounded-xl bg-[#b4532e] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  تقديم
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {isLoading ? (
        <p className="text-sm text-[#4c5750]">جاري التحميل...</p>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-8 text-center text-sm text-[#4c5750]">
          لم تنشر أي قطعة بعد.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-3 rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-3">
                {item.thumbUrl && (
                  <img
                    src={item.thumbUrl}
                    alt={item.titleAr}
                    className="h-16 w-16 rounded-xl border border-[#e4dfd4] object-cover"
                  />
                )}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/items/${item.id}`}
                      className="text-sm font-bold text-[#1b211d] no-underline hover:underline"
                    >
                      {item.titleAr}
                    </Link>
                    <ChannelBadge
                      channel={item.sellerChannel}
                      listingType={item.listingType}
                      serviceMode={item.serviceMode}
                    />
                  </div>
                  <div className="text-xs text-[#4c5750]">
                    {item.listingType === 'donation' ? (
                      <span>تبرع مجاني</span>
                    ) : (
                      <span>
                        السعر: <Money agorot={item.priceAgorot} /> • المتوقع لك:{' '}
                        <Money agorot={item.expectedProceedsAgorot} alwaysDecimals />
                      </span>
                    )}
                  </div>
                  {item.moderationNote && (
                    <div className="text-xs text-(--accent-terracotta)">ملاحظة الإدارة: {item.moderationNote}</div>
                  )}
                  {(item.variants ?? []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {item.variants?.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          disabled={v.availableStock < 1 || outsideSaleMutation.isPending}
                          onClick={() => outsideSaleMutation.mutate(v.id)}
                          className="rounded-lg border border-[#c9c1b0] bg-[#faf8f4] px-2 py-1 text-[11px] font-medium text-[#1b211d] disabled:opacity-50"
                        >
                          تم البيع خارج التطبيق ({v.sizeLabel}: متاح {v.availableStock}/{v.physicalStock})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                {item.moderationStatus !== 'rejected' &&
                  !(item.moderationStatus === 'archived' && item.archiveReason !== 'expired') && (
                    <button
                      type="button"
                      onClick={() => renewMutation.mutate(item.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#295b42]/30 bg-[#ffffff] px-2.5 py-1 text-xs font-semibold text-[#295b42]"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      <span>تجديد مجاني</span>
                    </button>
                  )}
                {item.moderationStatus === 'active' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#eaf3ee] px-3 py-1 text-[#295b42]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>منشور</span>
                  </span>
                )}
                {item.moderationStatus === 'pending_review' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#fceee8] px-3 py-1 text-(--accent-terracotta)">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>بانتظار المراجعة</span>
                  </span>
                )}
                {item.moderationStatus === 'archived' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#f2ede3] px-3 py-1 text-(--accent-terracotta)">
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{item.archiveReason === 'expired' ? 'منتهي الصلاحية' : 'مؤرشف إدارياً'}</span>
                  </span>
                )}
                {item.moderationStatus === 'rejected' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#f2ede3] px-3 py-1 text-[#4c5750]">
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>مرفوض</span>
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {actionNotice && (
        <div className="rounded-xl border border-[#295b42]/30 bg-[#eaf3ee] p-3 text-xs text-[#295b42]">
          {actionNotice}
        </div>
      )}

      {(sellerInspections?.items.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">طلبات الفحص الواردة (₪5)</h2>
          <div className="space-y-2">
            {sellerInspections?.items.map((insp) => (
              <div key={insp.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#faf8f4] p-3 text-xs">
                <span>
                  {insp.listingTitle} (<bdi dir="ltr">{insp.sizeLabel}</bdi>) —{' '}
                  {labelOrFallback(INSPECTION_STATUS_LABELS_AR, insp.status)}
                </span>
                {insp.status === 'requested' && (
                  <button
                    type="button"
                    onClick={() => confirmInspectionMutation.mutate(insp.id)}
                    className="rounded-lg bg-[#1d5b79] px-3 py-1.5 font-semibold text-white"
                  >
                    تأكيد وحجز للفحص
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {((offersData?.items ?? []).filter((o) => o.sellerId === user.id).length > 0) && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">عروض المشترين الواردة</h2>
          <div className="space-y-2">
            {(offersData?.items ?? [])
              .filter((o) => o.sellerId === user.id)
              .map((o) => <SellerOffer key={o.id} offer={o} />)}
          </div>
        </section>
      )}

      {(sellerOrders?.items.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">طلبات الشراء الواردة ({sellerOrders?.items.length})</h2>
          <div className="space-y-2.5">
            {sellerOrders?.items.map((ord) => (
              <div key={ord.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#faf8f4] p-3 text-xs">
                <div>
                  <div className="font-bold">
                    طلب #{ord.id.slice(0, 10)} — {labelOrFallback(ORDER_STATUS_LABELS_AR, ord.status)}
                  </div>
                  <div className="text-[#4c5750]">
                    الإجمالي: <Money agorot={ord.subtotalAgorot} />
                    {ord.sellerProceedsAgorot !== undefined && (
                      <>
                        {' • الصافي المتوقع: '}
                        <Money agorot={ord.sellerProceedsAgorot} alwaysDecimals />
                      </>
                    )}
                  </div>
                </div>
                {ord.status === 'pending_seller_confirmation' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => confirmOrderMutation.mutate(ord.id)}
                      className="rounded-lg bg-[#295b42] px-3 py-1 font-semibold text-white"
                    >
                      تأكيد التجهيز
                    </button>
                    <button
                      type="button"
                      onClick={() => cancelOrderMutation.mutate(ord.id)}
                      className="rounded-lg border border-[#b4532e]/40 px-3 py-1 font-semibold text-(--accent-terracotta)"
                    >
                      إلغاء
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
