import { FavoriteButton } from '@web/components/FavoriteButton';
import { ListingSellerReviews } from '@web/components/reviews/PublicSellerReviewsSection';
import { ReturnTerms } from '@web/components/ReturnTerms';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Flag, Lock, MapPin, MessageSquare, Ruler, ShieldCheck, ShoppingBag } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import {
  CATEGORY_SPECS,
  CONDITION_META,
  DEFECT_LABELS_AR,
  MEASUREMENT_META,
  type AllowedCategory,
  type MeasurementKey,
} from '@domain/listings/rules';
import { STRUCTURED_PROMPTS_AR } from '@domain/messaging/contact-filter';
import { parseShekelsToAgorot } from '@shared/arabic/normalize';
import { ChannelBadge, InspectedProductBadge, Money, VerifiedMerchantBadge } from '@web/components/Badges';
import {
  addToCart,
  createOffer,
  fetchListingById,
  fetchMe,
  reportListing,
  requestInspection,
  sendMessage,
} from '@web/lib/api';

export function ListingDetailPage() {
  const qc = useQueryClient();
  const { id = '' } = useParams();
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [offerInput, setOfferInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<Array<{ id: string; bodyAr: string }>>([]);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState('inflated_reference_price');
  const [reportDetails, setReportDetails] = useState('');
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  const { data: meData } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['listing', id],
    queryFn: () => fetchListingById(id),
    enabled: Boolean(id),
  });

  const reportMutation = useMutation({
    mutationFn: () => reportListing(id, { reason: reportReason, details: reportDetails }),
    onSuccess: () => {
      setShowReportForm(false);
      setReportDetails('');
      setReportNotice('تم إرسال البلاغ لمراجعة الإدارة بسرية.');
    },
  });

  const addToCartMutation = useMutation({
    mutationFn: (variantId: string) => addToCart({ listingId: id, variantId, quantity: 1 }),
    onSuccess: () => {
      setActionError(null);
      setActionNotice('تمت إضافة القطعة إلى السلة (بدون حجز للمخزون حتى بدء الدفع).');
      qc.invalidateQueries({ queryKey: ['cart'] });
    },
    onError: (err) => {
      setActionNotice(null);
      setActionError((err as Error).message);
    },
  });

  const inspectionMutation = useMutation({
    mutationFn: (variantId: string) => requestInspection(id, variantId),
    onSuccess: () => {
      setActionError(null);
      setActionNotice('تم إرسال طلب الفحص (₪5). لا يتم حجز القطعة إلا بعد تأكيد البائع.');
      qc.invalidateQueries({ queryKey: ['buyer-inspections'] });
    },
    onError: (err) => {
      setActionNotice(null);
      setActionError((err as Error).message);
    },
  });

  const offerMutation = useMutation({
    mutationFn: (params: { variantId: string; offeredPriceAgorot: number }) => createOffer(id, params),
    onSuccess: (res) => {
      setActionError(null);
      setOfferInput('');
      setActionNotice(res.noteAr);
      qc.invalidateQueries({ queryKey: ['my-offers'] });
    },
    onError: (err) => {
      setActionNotice(null);
      setActionError((err as Error).message);
    },
  });

  const chatMutation = useMutation({
    mutationFn: (p: { kind: 'structured' | 'text'; bodyAr: string }) => sendMessage(id, p),
    onSuccess: (res) => {
      setActionError(null);
      setChatInput('');
      setChatMessages((prev) => [...prev, { id: res.message.id, bodyAr: res.message.bodyAr }]);
    },
    onError: (err) => {
      setActionError((err as Error).message);
    },
  });

  if (isLoading) {
    return <p className="text-sm text-[#4c5750]">جاري تحميل تفاصيل القطعة...</p>;
  }
  if (isError || !data?.listing) {
    return (
      <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-6 space-y-3">
        <p className="m-0 text-base font-semibold text-[#1b211d]">
          {(error as Error)?.message ?? 'تعذر العثور على القطعة المطلوبة.'}
        </p>
        <Link to="/" className="text-sm font-medium text-[#295b42] underline">
          العودة إلى التصفح
        </Link>
      </div>
    );
  }

  const item = data.listing;
  const user = meData?.user ?? null;
  const variants = item.variants ?? [];
  const activeVariant = variants.find((v) => v.id === selectedVariantId) ?? variants[0];
  const displayedPriceAgorot =
    item.listingType === 'donation' ? 0 : (activeVariant?.variantPriceAgorot ?? item.priceAgorot);
  const displayedDiscountPct =
    item.regularPriceAgorot !== null && item.regularPriceAgorot > displayedPriceAgorot
      ? Math.round(((item.regularPriceAgorot - displayedPriceAgorot) / item.regularPriceAgorot) * 100)
      : item.discountPct;
  const activeVariantIsInspected = item.isInspected || Boolean(activeVariant?.isInspected);
  const activePhoto = item.photos[activePhotoIndex] ?? item.photos[0];
  const categoryLabel = CATEGORY_SPECS[item.category as AllowedCategory]?.labelAr ?? item.category;
  const measurementEntries = Object.entries(item.measurements).filter(
    ([, v]) => typeof v === 'number' && v > 0,
  ) as [MeasurementKey, number][];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="contents lg:block lg:space-y-3 lg:col-span-7">
        <div className="overflow-hidden rounded-2xl border border-[#e4dfd4] bg-[#ffffff]">
          <div className="aspect-[4/3] max-lg:max-h-[40vh] w-full bg-[#f2ede3]">
            {activePhoto ? (
              <img src={activePhoto.displayUrl} alt={item.titleAr} className="h-full w-full object-contain" />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-[#4c5750]">لا توجد صورة</div>
            )}
          </div>
          {item.hasCatalogPhoto && (
            <div className="border-t border-[#e4dfd4] bg-[#faf8f4] px-4 py-2 text-xs text-[#4c5750]">
              تتضمن هذه القطعة صورة توضيحية من الكتالوج بالإضافة إلى صورة القطعة الحقيقية.
            </div>
          )}
        </div>

        {item.photos.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {item.photos.map((photo, index) => (
              <button
                key={photo.id}
                aria-label={`الصورة ${index + 1}`}
                type="button"
                onClick={() => setActivePhotoIndex(index)}
                className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border ${
                  index === activePhotoIndex ? 'border-[#295b42] ring-2 ring-[#295b42]/30' : 'border-[#e4dfd4]'
                }`}
              >
                <img src={photo.thumbUrl} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}

        <div id="measurements" className="scroll-mt-24 max-lg:order-last rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-4">
          <div className="flex items-center gap-2 text-base font-bold text-[#1b211d]">
            <Ruler className="h-5 w-5 text-[#295b42]" aria-hidden="true" />
            <span>القياسات والحالة</span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-xl bg-[#faf8f4] p-3">
              <div className="text-xs text-[#4c5750]">التصنيف</div>
              <div className="font-semibold text-[#1b211d]">{categoryLabel}</div>
            </div>
            <div className="rounded-xl bg-[#faf8f4] p-3">
              <div className="text-xs text-[#4c5750]">الحالة</div>
              <div className="font-semibold text-[#1b211d]">
                {CONDITION_META[item.condition]?.ar ?? item.condition}
              </div>
            </div>
            <div className="rounded-xl bg-[#faf8f4] p-3">
              <div className="text-xs text-[#4c5750]">المقاس واللون</div>
              <div className="font-semibold text-[#1b211d]">
                <bdi dir="ltr">{item.sizeLabel}</bdi> • {item.colorAr}
              </div>
            </div>
          </div>

          {measurementEntries.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#e4dfd4] text-start text-xs text-[#4c5750]">
                    <th className="py-2 text-start font-medium">القياس</th>
                    <th className="py-2 text-start font-medium">القيمة</th>
                  </tr>
                </thead>
                <tbody>
                  {measurementEntries.map(([key, val]) => {
                    const meta = MEASUREMENT_META[key];
                    return (
                      <tr key={key} className="border-b border-[#e4dfd4]/60">
                        <td className="py-2 text-[#1b211d]">{meta?.labelAr ?? key}</td>
                        <td className="py-2 font-semibold text-[#1b211d]">
                          <bdi dir="ltr" className="tabular-nums">
                            {val} {meta?.unit === 'size' ? '' : 'سم'}
                          </bdi>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 text-sm">
            <div className="font-semibold text-[#1b211d]">إفصاح العيوب:</div>
            {item.noKnownDefects ? (
              <p className="m-0 mt-1 text-[#295b42]">لا يوجد عيوب معروفة بحسب إفصاح البائع.</p>
            ) : (
              <div className="mt-1 space-y-1">
                <div className="flex flex-wrap gap-1.5">
                  {item.defects.map((d) => (
                    <span
                      key={d}
                      className="rounded-md border border-[#b4532e]/30 bg-[#fceee8] px-2 py-0.5 text-xs font-medium text-(--accent-terracotta)"
                    >
                      {DEFECT_LABELS_AR[d] ?? d}
                    </span>
                  ))}
                </div>
                {item.defectDetails && <p className="m-0 text-xs text-[#4c5750]">{item.defectDetails}</p>}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-4 lg:col-span-5">
        <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <ChannelBadge
              channel={item.sellerChannel}
              listingType={item.listingType}
              serviceMode={item.serviceMode}
            />
            {item.seller.isVerifiedMerchant && <VerifiedMerchantBadge />}
            {activeVariantIsInspected && <InspectedProductBadge />}
          </div>

          <a href="#measurements" className="lg:hidden text-sm underline text-[#295b42]">القياسات والحالة</a>
          <h1 className="m-0 text-xl sm:text-2xl font-bold text-[#1b211d]">{item.titleAr}</h1>

          {item.listingType === 'donation' ? (
            <div className="rounded-xl bg-[#f4eef6] p-3.5 text-sm text-[#6b4e71]">
              <div className="text-lg font-bold">تبرع مجاني — <bdi dir="ltr">₪0</bdi></div>
              <p className="m-0 mt-1 text-xs">
                القطعة مجانية بدون عمولة، ويتم اختيار المستفيد بخصوصية تامة من قبل المتبرع.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="text-2xl font-bold text-[#1b211d]">
                  <Money agorot={displayedPriceAgorot} />
                </span>
                {item.regularPriceAgorot !== null && (
                  <span className="text-sm text-[#4c5750] line-through">
                    <Money agorot={item.regularPriceAgorot} />
                  </span>
                )}
                {displayedDiscountPct !== null && (
                  <span className="rounded-full bg-[#fceee8] px-2.5 py-0.5 text-xs font-bold text-(--accent-terracotta)">
                    خصم <bdi dir="ltr">{displayedDiscountPct}%</bdi>
                  </span>
                )}
              </div>
              <p className="m-0 text-xs text-[#4c5750]">
                {item.isNegotiable ? 'السعر قابل للتفاوض ضمن العروض الرسمية.' : 'سعر ثابت.'}
              </p>
            </div>
          )}

          <p className="m-0 text-sm text-[#1b211d] whitespace-pre-line">{item.descriptionAr}</p>

          <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 text-xs text-[#4c5750] space-y-1.5">
            <div className="font-semibold text-[#1b211d]">خيارات التسليم والدفع:</div>
            <div>
              {item.fulfillmentOptions.includes('shop_pickup') && '• استلام مجاني من المحل في جنين '}
              {item.fulfillmentOptions.includes('courier_delivery') && '• توصيل عبر شركة معتمدة (يدفع المشتري أجرة التوصيل)'}
            </div>
            {item.listingType === 'sale' && <ReturnTerms channel={item.sellerChannel} />}
          </div>

          {!user?.phoneVerified ? (
            <div className="rounded-xl border border-[#295b42]/30 bg-[#eaf3ee] p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#295b42]">
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>توثيق الهاتف مطلوب قبل الطلب أو التبرع</span>
              </div>
              <p className="m-0 text-xs text-[#1b211d]">
                يمكنك التصفح بحرية كزائر. لتقديم عرض، طلب فحص (₪5)، الشراء، أو طلب تبرع، وثّق رقمك (+970 / +972).
              </p>
              <Link
                to="/auth"
                className="inline-block rounded-xl bg-[#295b42] px-4 py-2 text-xs font-semibold text-white no-underline hover:bg-[#1f4733]"
              >
                وثّق رقم هاتفك الآن
              </Link>
            </div>
          ) : item.listingType === 'donation' ? (
            <Link
              to={`/donations?listingId=${encodeURIComponent(item.id)}`}
              className="inline-block rounded-xl bg-[#295b42] px-4 py-2 text-sm font-semibold text-white"
            >
              {item.seller.id === user.id ? 'إدارة طلبات التبرع' : 'طلب القطعة بخصوصية'}
            </Link>
          ) : (() => {
            const isOwnListing = item.seller.id === user.id;

            return (
              <div className="space-y-4">
                {variants.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-[#1b211d]">اختر المقاس المتاح:</div>
                    <div className="flex flex-wrap gap-2">
                      {variants.map((v) => {
                        const isSelected = activeVariant?.id === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => setSelectedVariantId(v.id)}
                            className={`rounded-xl px-3 py-1.5 text-xs font-medium ${
                              isSelected
                                ? 'bg-[#1b211d] text-white'
                                : 'border border-[#c9c1b0] bg-[#faf8f4] text-[#1b211d]'
                            }`}
                          >
                            <bdi dir="ltr">{v.sizeLabel}</bdi> ({v.colorAr}) —{' '}
                            {v.isInspectionReserved
                              ? 'محجوز للفحص'
                              : v.availableStock > 0
                                ? `المتوفر: ${v.availableStock}`
                                : 'غير متوفر'}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {actionNotice && (
                  <div className="rounded-xl bg-[#eaf3ee] p-3 text-xs text-[#295b42]">{actionNotice}</div>
                )}
                {actionError && (
                  <div className="flex items-center gap-1.5 rounded-xl bg-[#fceee8] p-3 text-xs text-(--accent-terracotta)">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{actionError}</span>
                  </div>
                )}

                {!isOwnListing && <FavoriteButton listingId={item.id} />}
                {!isOwnListing && activeVariant && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={activeVariant.availableStock < 1 || addToCartMutation.isPending}
                        onClick={() => addToCartMutation.mutate(activeVariant.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#295b42] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1f4733] disabled:opacity-50"
                      >
                        <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                        <span>أضف إلى السلة</span>
                      </button>

                      {item.serviceMode === 'self' && (
                        <button
                          type="button"
                          disabled={activeVariant.availableStock < 1 || inspectionMutation.isPending}
                          onClick={() => inspectionMutation.mutate(activeVariant.id)}
                          className="rounded-xl border border-[#1d5b79] bg-[#e7f2f7] px-4 py-2.5 text-xs font-bold text-[#1d5b79] disabled:opacity-50"
                        >
                          طلب فحص مسبق (₪5)
                        </button>
                      )}
                    </div>

                    {item.isNegotiable && (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label="قيمة عرضك بالشيكل"
                          value={offerInput}
                          onChange={(e) => setOfferInput(e.target.value)}
                          placeholder="قيمة عرضك بالشيكل (٢٤ ساعة)"
                          className="min-w-0 flex-1 rounded-xl border border-[#c9c1b0] bg-[#faf8f4] px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const agorot = parseShekelsToAgorot(offerInput);
                            if (agorot && agorot > 0) {
                              offerMutation.mutate({
                                variantId: activeVariant.id,
                                offeredPriceAgorot: agorot,
                              });
                            }
                          }}
                          className="rounded-xl bg-[#1b211d] px-3.5 py-2 text-xs font-semibold text-white"
                        >
                          تقديم عرض
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {!isOwnListing && (
                  <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#1b211d]">
                      <MessageSquare className="h-4 w-4 text-[#295b42]" aria-hidden="true" />
                      <span>اسأل البائع داخل المنصة (محظور مشاركة أرقام أو روابط)</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {STRUCTURED_PROMPTS_AR.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => chatMutation.mutate({ kind: 'structured', bodyAr: prompt })}
                          className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1 text-[11px] text-[#1b211d] hover:bg-[#f2ede3]"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        aria-label="رسالة للبائع"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder="اسأل عن القياس أو الحالة..."
                        className="min-w-0 flex-1 rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={chatMutation.isPending || chatInput.trim().length === 0}
                        onClick={() => chatMutation.mutate({ kind: 'text', bodyAr: chatInput })}
                        className="rounded-lg bg-[#295b42] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        إرسال
                      </button>
                    </div>
                    {chatMessages.length > 0 && (
                      <div className="space-y-1 pt-1">
                        {chatMessages.map((m) => (
                          <div key={m.id} className="rounded-lg bg-[#ffffff] px-2.5 py-1.5 text-xs text-[#1b211d]">
                            {m.bodyAr}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs text-[#4c5750]">البائع</div>
              <div className="text-base font-bold text-[#1b211d]">{item.seller.displayName}</div>
            </div>
            <div className="flex items-center gap-1 text-xs text-[#4c5750]">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{item.seller.area}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-[#faf8f4] p-2.5">
              <div className="text-[#4c5750]">مبيعات مكتملة</div>
              <div className="font-bold text-[#1b211d] tabular-nums">{item.seller.completedSalesCount}</div>
            </div>
            <div className="rounded-lg bg-[#faf8f4] p-2.5">
              <div className="text-[#4c5750]">إعلانات بيع نشطة</div>
              <div className="font-bold text-[#1b211d] tabular-nums">{item.seller.activeListingsCount}</div>
            </div>
          </div>

          <div className="text-xs text-[#4c5750] space-y-1">
            {item.seller.isVerifiedMerchant && (
              <div className="flex items-center gap-1.5 text-[#295b42]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>بائع موثّق: حساب محل تمت مراجعته إدارياً.</span>
              </div>
            )}
            {item.isInspected && (
              <div className="flex items-center gap-1.5 text-[#1d5b79]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>منتج مفحوص: تم فحص القطعة وتأكيد حالتها وقياساتها يدوياً.</span>
              </div>
            )}
          </div>

          {reportNotice && (
            <div className="rounded-lg bg-[#eaf3ee] p-2.5 text-xs text-[#295b42]">{reportNotice}</div>
          )}

          {user?.phoneVerified && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowReportForm((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-(--accent-terracotta) hover:underline"
              >
                <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>الإبلاغ عن المنتج</span>
              </button>

              {showReportForm && (
                <div className="mt-3 space-y-2.5 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3">
                  <select
                    aria-label="سبب البلاغ"
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="w-full rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-2.5 py-1.5 text-xs"
                  >
                    <option value="inflated_reference_price">سعر مرجعي مبالغ فيه قبل الخصم</option>
                    <option value="suspected_counterfeit">اشتباه تقليد علامة تجارية</option>
                    <option value="misleading_condition">وصف أو حالة غير مطابقة</option>
                    <option value="prohibited_item">صنف ممنوع</option>
                    <option value="contact_sharing">محاولة نشر رقم أو تواصل خارجي</option>
                    <option value="other">سبب آخر</option>
                  </select>
                  <textarea
                    rows={2}
                    aria-label="تفاصيل البلاغ"
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="اكتب تفاصيل البلاغ..."
                    className="w-full rounded-lg border border-[#c9c1b0] bg-[#ffffff] p-2 text-xs"
                  />
                  {reportMutation.isError && (
                    <div className="flex items-center gap-1 text-xs text-(--accent-terracotta)">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{(reportMutation.error as Error).message}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={reportMutation.isPending || reportDetails.trim().length < 5}
                    onClick={() => reportMutation.mutate()}
                    className="rounded-lg bg-[#b4532e] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    إرسال البلاغ
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {item.listingType === 'sale' && <ListingSellerReviews sellerId={item.seller.id} />}
    </div>
  );
}
