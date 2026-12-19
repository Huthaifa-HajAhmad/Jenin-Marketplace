import { BuyerInspectionFee } from '@web/components/BuyerInspectionFee';
import { ReturnTerms } from '@web/components/ReturnTerms';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Clock, Lock, ShoppingBag, Trash2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Money } from '@web/components/Badges';
import {
  addToCart,
  decideInspection,
  fetchBuyerInspections,
  fetchBuyerOrders,
  fetchCart,
  fetchConsolidationGroup,
  fetchMe,
  fetchOffersMine,
  removeCartItem,
  respondOffer,
  startCheckout,
  submitCheckout,
  submitDelayChoice,
} from '@web/lib/api';
import {
  CONSOLIDATION_STATUS_LABELS_AR,
  FULFILLMENT_LABELS_AR,
  INSPECTION_FINDING_LABELS_AR,
  INSPECTION_STATUS_LABELS_AR,
  OFFER_STATUS_LABELS_AR,
  ORDER_STATUS_LABELS_AR,
  formatDeadlineCountdown,
  formatPalestineDateTime,
  labelOrFallback,
} from '@web/lib/formatters';

export function CartCheckoutPage() {
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const { data: meData } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const user = meData?.user ?? null;
  const userId = user?.id ?? null;

  const [fulfillmentMethod, setFulfillmentMethod] = useState<'shop_pickup' | 'hub_delivery' | 'direct_courier'>(
    'shop_pickup',
  );
  const [activeSession, setActiveSession] = useState<{
    checkoutSessionId: string;
    expiresAt: string;
  } | null>(() => {
    const sid = searchParams.get('session');
    const exp = searchParams.get('expiresAt');
    return sid && exp ? { checkoutSessionId: sid, expiresAt: exp } : null;
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const status = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState<{ text: string; focus?: boolean } | null>(null);
  useEffect(() => {
    if (notice?.focus) status.current?.focus();
  }, [notice]);
  const [splitConsentByGroup, setSplitConsentByGroup] = useState<Record<string, boolean>>({});

  const { data: cartData } = useQuery({
    queryKey: ['cart', userId],
    queryFn: fetchCart,
    enabled: Boolean(user?.phoneVerified),
  });
  const { data: ordersData } = useQuery({
    queryKey: ['buyer-orders', userId],
    queryFn: fetchBuyerOrders,
    enabled: Boolean(user?.phoneVerified),
  });
  const { data: inspectionsData } = useQuery({
    queryKey: ['buyer-inspections', userId],
    queryFn: fetchBuyerInspections,
    enabled: Boolean(user?.phoneVerified),
  });
  const { data: offersData } = useQuery({
    queryKey: ['my-offers', userId],
    queryFn: fetchOffersMine,
    enabled: Boolean(user?.phoneVerified),
  });

  const orders = ordersData?.items ?? [];
  const expired = (inspectionsData?.items ?? []).filter(item =>
    item.status === 'report_ready' && item.decisionExpiresAt && Date.parse(item.decisionExpiresAt) <= nowMs);
  const expiredIds = expired.map(item => item.id).join(',');
  useEffect(() => {
    if (expiredIds) void qc.invalidateQueries({ queryKey: ['buyer-inspections', userId] });
  }, [expiredIds, qc, userId]);
  const inspections = (inspectionsData?.items ?? []).map(item =>
    expired.includes(item) ? { ...item, status: 'expired' } : item);
  const uniqueGroupIds = [...new Set(orders.map((o) => o.checkoutGroupId))];

  const groupQueries = useQueries({
    queries: uniqueGroupIds.map((gid) => ({
      queryKey: ['consolidation-group', userId, gid],
      queryFn: () => fetchConsolidationGroup(gid),
      enabled: Boolean(user?.phoneVerified && gid),
    })),
  });

  const hasInspectionDecisionCountdown = inspections.some(
    (i) => i.status === 'report_ready' && Boolean(i.decisionExpiresAt),
  );

  useEffect(() => {
    if (!activeSession && !hasInspectionDecisionCountdown) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeSession, hasInspectionDecisionCountdown]);

  const delayChoiceMutation = useMutation({
    mutationFn: (p: {
      groupId: string;
      choice: 'wait' | 'cancel_missing' | 'split_delivery' | 'collect_available_now';
      consentGiven?: boolean;
      consentedExtraFeeAgorot?: number;
    }) =>
      submitDelayChoice(p.groupId, {
        choice: p.choice,
        consentGiven: p.consentGiven,
        consentedExtraFeeAgorot: p.consentedExtraFeeAgorot,
      }),
    onSuccess: () => {
      setNotice({ text: 'تم تحديث قرار التجميع بنجاح.', focus: true });
      qc.invalidateQueries({ queryKey: ['consolidation-group'] });
      qc.invalidateQueries({ queryKey: ['buyer-orders'] });
    },
  });

  const removeMutation = useMutation({
    mutationFn: removeCartItem,
    onSuccess: () => {
      startCheckoutMutation.reset();
      setNotice({ text: 'تمت إزالة القطعة من السلة.', focus: true });
      return qc.invalidateQueries({ queryKey: ['cart'] });
    },
  });

  const startCheckoutMutation = useMutation({
    mutationFn: () => startCheckout({ fulfillmentMethod }),
    onSuccess: (res) => {
      setActiveSession({ checkoutSessionId: res.checkoutSessionId, expiresAt: res.expiresAt });
      setNotice({ text: 'تم حجز الكميات المختارة لمدة ١٠ دقائق. أكمل الإرسال قبل انتهاء المؤقت.' });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
  });

  const submitCheckoutMutation = useMutation({
    mutationFn: (sessionId: string) => submitCheckout(sessionId),
    onSuccess: (res) => {
      setActiveSession(null);
      setNotice({ text: `تم إرسال ${res.orders.length} طلب بنجاح! كل بائع استلم طلباً مستقلاً ضمن نفس المجموعة.`, focus: true });
      qc.invalidateQueries({ queryKey: ['cart'] });
      qc.invalidateQueries({ queryKey: ['buyer-orders'] });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
  });

  const inspectionDecisionMutation = useMutation({
    mutationFn: (p: { id: string; action: 'proceed_to_checkout' | 'decline' }) =>
      decideInspection(p.id, { action: p.action, fulfillmentMethod }),
    onError: () => qc.invalidateQueries({ queryKey: ['buyer-inspections', userId] }),
    onSuccess: (res) => {
      if (res.checkoutSessionId && res.expiresAt) {
        setActiveSession({ checkoutSessionId: res.checkoutSessionId, expiresAt: res.expiresAt });
        setNotice({ text: 'تم تحويل حجز الفحص إلى حجز دفع لمدة ١٠ دقائق.' });
      } else {
        setNotice({ text: 'تم إلغاء طلب الفحص وتحرير القطعة.', focus: true });
      }
      qc.invalidateQueries({ queryKey: ['buyer-inspections'] });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
  });

  const offerRespondMutation = useMutation({
    mutationFn: (p: { id: string; action: 'accept' | 'reject' }) => respondOffer(p.id, { action: p.action }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-offers'] }),
  });

  const addOfferToCartMutation = useMutation({
    mutationFn: (p: { listingId: string; variantId: string; offerId: string }) =>
      addToCart({ listingId: p.listingId, variantId: p.variantId, quantity: 1, offerId: p.offerId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cart'] });
      setNotice({ text: 'تمت إضافة العرض المقبول إلى السلة.' });
    },
  });

  if (!user?.phoneVerified) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#295b42]/30 bg-[#eaf3ee] p-6 space-y-3">
        <div className="flex items-center gap-2 font-bold text-[#295b42]">
          <Lock className="h-5 w-5" aria-hidden="true" />
          <span>سلة الشراء والطلبات</span>
        </div>
        <p className="m-0 text-sm text-[#1b211d]">يرجى توثيق رقم الهاتف (+970 / +972) لإدارة السلة وإتمام الطلبات.</p>
        <Link to="/auth" className="inline-block rounded-xl bg-[#295b42] px-4 py-2 text-sm font-semibold text-white no-underline">
          دخول وتوثيق الهاتف
        </Link>
      </div>
    );
  }

  const groups = cartData?.groups ?? [];
  const defaultParcelFeeAgorot = cartData?.defaultParcelDeliveryFeeAgorot ?? 2000;
  const offers = (offersData?.items ?? []).filter((o) => o.buyerId === user.id);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <ShoppingBag className="h-6 w-6 text-[#295b42]" aria-hidden="true" />
        <h1 className="m-0 text-2xl font-bold text-[#1b211d]">السلة، الفحوصات، والطلبات</h1>
      </div>

      <div ref={status} role="status" tabIndex={-1} className={notice ? 'scroll-mt-24' : 'sr-only'}>
        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-[#295b42]/30 bg-[#eaf3ee] p-3.5 text-sm text-[#295b42]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{notice.text}</span>
          </div>
        )}
      </div>

      {activeSession && (
        <section className="rounded-2xl border border-[#b4532e]/40 bg-[#fceee8] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-(--accent-terracotta)">
              <Clock className="h-5 w-5" aria-hidden="true" />
              <span>حجز الدفع النشط — مؤقت ١٠ دقائق</span>
            </div>
            <span className="rounded-full bg-[#ffffff] px-3 py-1 text-sm font-bold text-(--accent-terracotta)">
              <bdi dir="ltr" className="tabular-nums">
                {formatDeadlineCountdown(activeSession.expiresAt, nowMs)}
              </bdi>
            </span>
          </div>
          <p className="m-0 text-xs text-[#1b211d]">
            المقاسات المطلوبة محجوزة باسمك الآن. اضغط تأكيد لإرسال طلب منفصل لكل بائع قبل انتهاء العداد.
          </p>
          {submitCheckoutMutation.isError && (
            <div role="alert" className="flex items-center gap-1.5 text-xs text-(--accent-terracotta)">
              <AlertCircle className="h-4 w-4" aria-hidden="true" />
              <span>{(submitCheckoutMutation.error as Error).message}</span>
            </div>
          )}
          <button
            type="button"
            autoFocus={startCheckoutMutation.isSuccess || inspectionDecisionMutation.isSuccess}
            disabled={submitCheckoutMutation.isPending}
            onClick={() => submitCheckoutMutation.mutate(activeSession.checkoutSessionId)}
            className="rounded-xl bg-[#295b42] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1f4733]"
          >
            {submitCheckoutMutation.isPending ? 'جاري الإرسال...' : 'تأكيد وإرسال الطلبات'}
          </button>
        </section>
      )}

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-4">
        <h2 className="m-0 text-lg font-bold text-[#1b211d]">سلة الشراء (مجمّعة حسب البائع والقناة)</h2>
        {groups.length === 0 ? (
          <p className="m-0 text-sm text-[#4c5750]">سلتك فارغة حالياً. تصفّح القطع المتاحة لإضافتها.</p>
        ) : (
          <>
            <div className="space-y-4">
              {groups.map((g) => (
                <div
                  key={`${g.sellerId}-${g.sellerChannel}-${g.serviceMode ?? 'self'}`}
                  className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 space-y-3"
                >
                  <div className="text-sm font-bold text-[#1b211d]">
                    طلب البائع: {g.sellerDisplayName} ({g.sellerChannel === 'merchant' ? 'محل موثّق' : 'حساب شخصي'}
                    {g.serviceMode === 'managed' ? ' • خلّيها علينا' : ''})
                  </div>
                  <ReturnTerms channel={g.sellerChannel} />
                  <div className="space-y-2">
                    {g.items.map((item) => (
                      <div
                        key={item.cartItemId}
                        className="flex items-center justify-between gap-3 rounded-lg bg-[#ffffff] px-3 py-2 text-sm"
                      >
                        <div>
                          <Link to={`/items/${item.listingId}`} className="font-semibold text-[#1b211d] no-underline hover:underline">
                            {item.titleAr}
                          </Link>
                          {removeMutation.variables === item.cartItemId && removeMutation.error && (
                            <p role="alert" className="text-red-800">تعذّرت إزالة القطعة. {removeMutation.error.message}</p>
                          )}
                          <div className="text-xs text-[#4c5750]">
                            المقاس: <bdi dir="ltr">{item.sizeLabel}</bdi> • اللون: {item.colorAr} • الكمية: {item.quantity} (المتاح: {item.availableStock})
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-bold text-[#1b211d]">
                            <Money agorot={item.unitPriceAgorot * item.quantity} />
                          </span>
                          <button
                            type="button"
                            aria-label={`إزالة من السلة: ${item.titleAr}، ${item.sizeLabel}، ${item.colorAr}`}
                            onClick={() => removeMutation.mutate(item.cartItemId)}
                            className="text-(--accent-terracotta) hover:opacity-80"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 space-y-3">
              <div className="text-sm font-bold text-[#1b211d]">طريقة الاستلام</div>
              <div className="flex flex-wrap gap-3 text-xs sm:text-sm">
                {(
                  [
                    { id: 'shop_pickup', label: 'استلام مجاني من المحل في جنين (₪0)' },
                    {
                      id: 'hub_delivery',
                      label: `توصيل مُجمّع من المركز (${defaultParcelFeeAgorot / 100 > 0 ? `₪${defaultParcelFeeAgorot / 100} للطرد المجمّع` : 'مجاناً'})`,
                    },
                    { id: 'direct_courier', label: 'توصيل مباشر عبر شركة معتمدة' },
                  ] as const
                ).map((opt) => (
                  <label key={opt.id} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="fulfillment"
                      checked={fulfillmentMethod === opt.id}
                      onChange={() => setFulfillmentMethod(opt.id)}
                      className="accent-[#295b42]"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
              {startCheckoutMutation.isError && (
                <div role="alert" className="flex items-center gap-1.5 text-xs text-(--accent-terracotta)">
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  <span>{(startCheckoutMutation.error as Error).message}</span>
                </div>
              )}
              <button
                type="button"
                disabled={startCheckoutMutation.isPending}
                onClick={() => startCheckoutMutation.mutate()}
                className="rounded-xl bg-[#295b42] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1f4733]"
              >
                حجز القطع لمدة ١٠ دقائق وبدء الدفع
              </button>
            </div>
          </>
        )}
      </section>

      {inspections.length > 0 && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
          <h2 className="m-0 text-lg font-bold text-[#1b211d]">طلبات الفحص الخاصة بي (₪5)</h2>
          <div className="space-y-2.5">
            {inspections.map((insp) => (
              <div key={insp.id} className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 space-y-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">
                    {insp.listingTitle} — <bdi dir="ltr">{insp.sizeLabel}</bdi>
                  </span>
                  <span className="rounded-full bg-[#e7f2f7] px-2.5 py-0.5 text-xs font-semibold text-[#1d5b79]">
                    {labelOrFallback(INSPECTION_STATUS_LABELS_AR, insp.status)}
                  </span>
                </div>
                <div className="break-all text-xs">رقم الفحص: <bdi dir="ltr">{insp.id}</bdi></div>
                <BuyerInspectionFee inspection={insp} />
                {inspectionDecisionMutation.variables?.id === insp.id && inspectionDecisionMutation.error && (
                  <p role="alert" className="text-red-800">{inspectionDecisionMutation.error.message}</p>
                )}
                {insp.reportNotes && (
                  <p className="m-0 text-xs text-[#4c5750]">
                    نتيجة الفحص: {labelOrFallback(INSPECTION_FINDING_LABELS_AR, insp.finding)}. التقرير:{' '}
                    {insp.reportNotes}
                  </p>
                )}
                {insp.status === 'report_ready' && insp.decisionExpiresAt && (
                  <div className="flex items-center gap-2 text-xs text-(--accent-terracotta) font-semibold">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      مهلة قرار الفحص متبقي لها:{' '}
                      <bdi dir="ltr" className="tabular-nums">
                        {formatDeadlineCountdown(insp.decisionExpiresAt, nowMs)}
                      </bdi>{' '}
                      ({formatPalestineDateTime(insp.decisionExpiresAt)})
                    </span>
                  </div>
                )}
                {insp.status === 'report_ready' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => inspectionDecisionMutation.mutate({ id: insp.id, action: 'proceed_to_checkout' })}
                      className="rounded-lg bg-[#295b42] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      المتابعة للدفع (١٠ دقائق)
                    </button>
                    <button
                      type="button"
                      onClick={() => inspectionDecisionMutation.mutate({ id: insp.id, action: 'decline' })}
                      className="rounded-lg border border-[#b4532e]/40 px-3 py-1.5 text-xs font-semibold text-(--accent-terracotta)"
                    >
                      تراجع وتحرير القطعة
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {offers.length > 0 && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
          <h2 className="m-0 text-lg font-bold text-[#1b211d]">عروضي السعرية (٢٤ ساعة)</h2>
          <div className="space-y-2.5">
            {offers.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3 text-sm">
                <div>
                  <div className="font-bold">
                    {o.listingTitle} (<bdi dir="ltr">{o.sizeLabel}</bdi>)
                  </div>
                  {addOfferToCartMutation.variables?.offerId === o.id && addOfferToCartMutation.error && (
                    <p role="alert" className="text-red-800">تعذّرت إضافة العرض. {addOfferToCartMutation.error.message}</p>
                  )}
                  {offerRespondMutation.variables?.id === o.id && offerRespondMutation.error && (
                    <p role="alert" className="text-red-800">تعذّر الرد على العرض. {offerRespondMutation.error.message}</p>
                  )}
                  <div className="text-xs text-[#4c5750]">
                    عرضك: <Money agorot={o.offeredPriceAgorot} />
                    {o.counterPriceAgorot !== null && (
                      <>
                        {' '}
                        • آخر عرض مقابل: <Money agorot={o.counterPriceAgorot} />
                      </>
                    )}
                    {o.agreedPriceAgorot !== null && (
                      <>
                        {' '}
                        • السعر المتفق عليه: <Money agorot={o.agreedPriceAgorot} />
                      </>
                    )}
                    {' • '}الحالة: {labelOrFallback(OFFER_STATUS_LABELS_AR, o.status)}
                  </div>
                </div>
                {o.status === 'countered' && o.turn === 'buyer' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => offerRespondMutation.mutate({ id: o.id, action: 'accept' })}
                      className="rounded-lg bg-[#295b42] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      قبول العرض المقابل
                    </button>
                    <button
                      type="button"
                      onClick={() => offerRespondMutation.mutate({ id: o.id, action: 'reject' })}
                      className="rounded-lg border border-[#b4532e]/40 px-3 py-1.5 text-xs font-semibold text-(--accent-terracotta)"
                    >
                      رفض
                    </button>
                  </div>
                )}
                {o.status === 'accepted' && (
                  <button
                    type="button"
                    onClick={() =>
                      addOfferToCartMutation.mutate({
                        listingId: o.listingId,
                        variantId: o.variantId,
                        offerId: o.id,
                      })
                    }
                    className="rounded-lg bg-[#1b211d] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    إضافة بالسعر المتفق عليه للسلة
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {orders.length > 0 && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-4">
          <h2 className="m-0 text-lg font-bold text-[#1b211d]">طلباتي المرسلة ({orders.length})</h2>

          {groupQueries.map((gq, idx) => {
            const groupPayload = gq.data;
            const grp = groupPayload?.group;
            if (!grp) return null;
            const groupId = grp.checkoutGroupId;
            const parcelFeeAgorot = groupPayload.defaultParcelDeliveryFeeAgorot ?? defaultParcelFeeAgorot;
            const consentChecked = Boolean(splitConsentByGroup[groupId]);

            return (
              <div key={groupId || idx} className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 space-y-2.5 text-xs">
                <div className="font-bold text-[#1b211d]">
                  حالة تجميع المجموعة (#{groupId.slice(0, 8)}): {labelOrFallback(CONSOLIDATION_STATUS_LABELS_AR, grp.status)}
                </div>
                <div className="text-[#4c5750] space-y-0.5">
                  {grp.consolidationExpiresAt && (
                    <div>
                      مهلة التجميع (٧ أيام): {formatPalestineDateTime(grp.consolidationExpiresAt)}
                    </div>
                  )}
                  {grp.collectionExpiresAt && (
                    <div>
                      مهلة الاستلام المنفصلة (٧ أيام): {formatPalestineDateTime(grp.collectionExpiresAt)}
                    </div>
                  )}
                </div>
                {grp.status === 'delayed_buyer_choice' && (
                  <div className="space-y-2 pt-1">
                    {delayChoiceMutation.variables?.groupId === groupId && delayChoiceMutation.error && (
                      <p role="alert" className="text-red-800">تعذّر تحديث قرار التجميع. {delayChoiceMutation.error.message}</p>
                    )}
                    <div className="font-semibold text-(--accent-terracotta)">
                      تأخر أحد البائعين — اختر الإجراء المناسب بدون رسوم مفاجئة:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => delayChoiceMutation.mutate({ groupId, choice: 'cancel_missing' })}
                        className="rounded-lg bg-[#295b42] px-3 py-1.5 font-semibold text-white"
                      >
                        إلغاء المتأخر واستلام الجاهز
                      </button>
                      <button
                        type="button"
                        onClick={() => delayChoiceMutation.mutate({ groupId, choice: 'collect_available_now' })}
                        className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-3 py-1.5 font-semibold text-[#1b211d]"
                      >
                        استلام الجاهز من المحل (<bdi dir="ltr">₪0</bdi>)
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={consentChecked}
                          onChange={(e) =>
                            setSplitConsentByGroup((prev) => ({ ...prev, [groupId]: e.target.checked }))
                          }
                          className="accent-[#295b42]"
                        />
                        <span>
                          أوافق على شحن منفصل بتكلفة توصيل إضافية قدرها <Money agorot={parcelFeeAgorot} />
                        </span>
                      </label>
                      <button
                        type="button"
                        disabled={!consentChecked}
                        onClick={() =>
                          delayChoiceMutation.mutate({
                            groupId,
                            choice: 'split_delivery',
                            consentGiven: true,
                            consentedExtraFeeAgorot: parcelFeeAgorot,
                          })
                        }
                        className="rounded-lg bg-[#1b211d] px-3 py-1.5 font-semibold text-white disabled:opacity-50"
                      >
                        شحن منفصل
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <div className="space-y-3">
            {orders.map((ord) => (
              <div key={ord.id} className="rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-4 space-y-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">طلب #{ord.id.slice(0, 10)}</span>
                  <span className="rounded-full bg-[#eaf3ee] px-2.5 py-0.5 text-xs font-semibold text-[#295b42]">
                    {labelOrFallback(ORDER_STATUS_LABELS_AR, ord.status)}
                  </span>
                </div>
                <div className="text-xs text-[#4c5750]">
                  المجموع: <Money agorot={ord.subtotalAgorot} />
                  {(ord.quotedDeliveryFeeAgorot ?? 0) > 0 && (
                    <>
                      {' '}
                      • توصيل معتمد: <Money agorot={ord.quotedDeliveryFeeAgorot!} />
                    </>
                  )}
                  {' • '}التسليم: {labelOrFallback(FULFILLMENT_LABELS_AR, ord.fulfillmentMethod)}
                </div>
                <ul className="m-0 list-disc ps-5 text-xs text-[#1b211d]">
                  {ord.items.map((it) => (
                    <li key={it.id}>
                      {it.titleArSnapshot} (<bdi dir="ltr">{it.sizeLabel}</bdi> × {it.quantity}) — <Money agorot={it.lineTotalAgorot} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
