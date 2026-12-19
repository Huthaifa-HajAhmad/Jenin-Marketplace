import { useState } from 'react';
import { InspectionFeeForm } from '@web/components/InspectionFeeForm';
import { PaymentReview } from '@web/components/PaymentReview';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardCheck, ShieldAlert, X } from 'lucide-react';
import { Money } from '@web/components/Badges';
import {
  completeOrderHandover,
  decideMerchant,
  decideModerationListing,
  fetchAdminInspections,
  fetchAdminMerchants,
  fetchAdminModerationListings,
  fetchAdminOrders,
  fetchAdminReports,
  fetchAdminSettlements,
  fetchMe,
  markOrderArrivedAtHub,
  markSettlementPaid,
  placeDisputeHold,
  processFullRefund,
  recordManagedIntake,
  resolveReport,
  runWeeklySettlement,
  submitInspectionReport,
} from '@web/lib/api';
import {
  CUSTODY_STATUS_LABELS_AR,
  INSPECTION_STATUS_LABELS_AR,
  ORDER_STATUS_LABELS_AR,
  SETTLEMENT_STATUS_LABELS_AR,
  labelOrFallback,
} from '@web/lib/formatters';

export function AdminModerationPage() {
  const qc = useQueryClient();
  const [receipt, setReceipt] = useState<{ staff: string | null; title: string; ref: string }>();
  const { data: meData } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const user = meData?.user ?? null;
  const userId = user?.id ?? null;
  const isStaff = user?.role === 'staff' || user?.role === 'admin';

  const { data: pendingListings } = useQuery({
    queryKey: ['admin-listings', userId],
    queryFn: () => fetchAdminModerationListings('pending_review'),
    enabled: isStaff,
  });

  const { data: pendingMerchants } = useQuery({
    queryKey: ['admin-merchants', userId],
    queryFn: fetchAdminMerchants,
    enabled: isStaff,
  });

  const { data: reports } = useQuery({
    queryKey: ['admin-reports', userId],
    queryFn: fetchAdminReports,
    enabled: isStaff,
  });

  const { data: inspections } = useQuery({
    queryKey: ['admin-inspections', userId],
    queryFn: fetchAdminInspections,
    enabled: isStaff,
  });

  const { data: adminOrders } = useQuery({
    queryKey: ['admin-orders', userId],
    queryFn: fetchAdminOrders,
    enabled: isStaff,
  });

  const { data: adminSettlements } = useQuery({
    queryKey: ['admin-settlements', userId],
    queryFn: fetchAdminSettlements,
    enabled: isStaff,
  });

  const arriveHubMutation = useMutation({
    mutationFn: markOrderArrivedAtHub,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-orders'] }),
  });

  const handoverMutation = useMutation({
    mutationFn: (p: { orderId: string; totalAgorot: number; deliveryFeeAgorot: number; custodian: 'shop' | 'courier' }) =>
      completeOrderHandover(p.orderId, {
        custodian: p.custodian,
        actualCollectedAgorot: p.totalAgorot,
        deliveryFeeAgorot: p.deliveryFeeAgorot,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-orders'] });
      qc.invalidateQueries({ queryKey: ['admin-settlements'] });
    },
  });

  const managedIntakeMutation = useMutation({
    mutationFn: (listingId: string) => recordManagedIntake(listingId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-listings'] });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
  });

  const disputeMutation = useMutation({
    mutationFn: (orderId: string) => placeDisputeHold(orderId, 'تعليق نزاع إداري'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-orders'] });
      qc.invalidateQueries({ queryKey: ['admin-settlements'] });
    },
  });

  const refundMutation = useMutation({
    mutationFn: (orderId: string) => processFullRefund(orderId, 'استرداد كامل للطلب'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-orders'] });
      qc.invalidateQueries({ queryKey: ['admin-settlements'] });
    },
  });

  const runSettlementMutation = useMutation({
    mutationFn: runWeeklySettlement,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-settlements'] }),
  });

  const markPaidMutation = useMutation({
    mutationFn: markSettlementPaid,
    onSettled: () => qc.invalidateQueries({ queryKey: ['payment-review'] }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-settlements'] }),
  });

  const inspectionReportMutation = useMutation({
    mutationFn: (p: { id: string; finding: 'match' | 'disclosed_flaw' | 'material_mismatch'; reportNotes: string }) =>
      submitInspectionReport(p.id, { finding: p.finding, reportNotes: p.reportNotes }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-inspections'] });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
  });

  const listingMutation = useMutation({
    mutationFn: (p: { id: string; decision: 'approve' | 'reject'; markInspected?: boolean }) =>
      decideModerationListing(p.id, { decision: p.decision, markInspected: p.markInspected }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-listings'] });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
  });

  const merchantMutation = useMutation({
    mutationFn: (p: { id: string; decision: 'approve' | 'reject' }) => decideMerchant(p.id, p.decision),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-merchants'] });
    },
  });

  const reportMutation = useMutation({
    mutationFn: (p: { id: string; resolution: 'dismissed' | 'action_taken'; archiveListing?: boolean }) =>
      resolveReport(p.id, {
        resolution: p.resolution,
        note: p.resolution === 'action_taken' ? 'تمت معالجة البلاغ وإيقاف الإعلان' : 'تمت المراجعة ولا توجد مخالفة',
        archiveListing: p.archiveListing,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-reports'] });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
  });

  if (!isStaff) {
    return (
      <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-6 text-sm text-(--accent-terracotta)">
        هذه الصفحة مخصصة لفريق الإدارة والمراجعة فقط.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <ClipboardCheck className="h-6 w-6 text-[#295b42]" aria-hidden="true" />
        <h1 className="m-0 text-2xl font-bold text-[#1b211d]">لوحة المراجعة والاعتماد</h1>
      </div>

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
        <h2 className="m-0 text-base font-bold text-[#1b211d]">
          إعلانات بانتظار المراجعة ({pendingListings?.items.length ?? 0})
        </h2>
        {(pendingListings?.items.length ?? 0) === 0 ? (
          <p className="m-0 text-xs text-[#4c5750]">لا توجد إعلانات معلّقة.</p>
        ) : (
          <div className="space-y-2.5">
            {pendingListings?.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="text-sm font-bold text-[#1b211d]">{item.titleAr}</div>
                  <div className="text-xs text-[#4c5750]">
                    {item.sellerChannel === 'merchant' ? `محل (${item.shopName ?? item.sellerAlias})` : `شخصي (${item.sellerAlias})`}
                    {' • '}
                    {item.listingType === 'donation' ? 'تبرع' : <Money agorot={item.priceAgorot} />}
                    {item.discountPct !== null ? ` • خصم ${item.discountPct}%` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.serviceMode === 'managed' && !item.managedIntakeAt ? (
                    <button
                      type="button"
                      onClick={() => managedIntakeMutation.mutate(item.id)}
                      className="rounded-lg bg-[#295b42] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      استلام وفحص خلّيها علينا وتفعيل
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => listingMutation.mutate({ id: item.id, decision: 'approve' })}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#295b42] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>موافقة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          listingMutation.mutate({ id: item.id, decision: 'approve', markInspected: true })
                        }
                        className="rounded-lg bg-[#1d5b79] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        موافقة + مفحوص
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => listingMutation.mutate({ id: item.id, decision: 'reject' })}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#b4532e]/40 px-3 py-1.5 text-xs font-semibold text-(--accent-terracotta)"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>رفض</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
        <h2 className="m-0 text-base font-bold text-[#1b211d]">
          طلبات اعتماد المحلات ({pendingMerchants?.items.length ?? 0})
        </h2>
        {(pendingMerchants?.items.length ?? 0) === 0 ? (
          <p className="m-0 text-xs text-[#4c5750]">لا توجد طلبات تجار جديدة.</p>
        ) : (
          <div className="space-y-2.5">
            {pendingMerchants?.items.map((m) => (
              <div
                key={m.id}
                className="flex flex-col gap-3 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5 text-xs">
                  <div className="text-sm font-bold text-[#1b211d]">{m.shopName}</div>
                  <div className="text-[#4c5750]">
                    {m.aliasName} • {m.area} — {m.merchantProofNote}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => merchantMutation.mutate({ id: m.id, decision: 'approve' })}
                    className="rounded-lg bg-[#295b42] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    اعتماد المحل
                  </button>
                  <button
                    type="button"
                    onClick={() => merchantMutation.mutate({ id: m.id, decision: 'reject' })}
                    className="rounded-lg border border-[#b4532e]/40 px-3 py-1.5 text-xs font-semibold text-(--accent-terracotta)"
                  >
                    رفض
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-(--accent-terracotta)" aria-hidden="true" />
          <h2 className="m-0 text-base font-bold text-[#1b211d]">البلاغات ({reports?.items.length ?? 0})</h2>
        </div>
        {(reports?.items.length ?? 0) === 0 ? (
          <p className="m-0 text-xs text-[#4c5750]">لا توجد بلاغات مسجلة.</p>
        ) : (
          <div className="space-y-2.5">
            {reports?.items.map((r) => (
              <div
                key={r.id}
                className="flex flex-col gap-3 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5 text-xs">
                  <div className="text-sm font-bold text-[#1b211d]">{r.listingTitle}</div>
                  <div className="text-[#4c5750]">
                    {r.reason} — {r.details} ({r.status})
                  </div>
                </div>
                {r.status === 'open' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        reportMutation.mutate({ id: r.id, resolution: 'action_taken', archiveListing: true })
                      }
                      className="rounded-lg bg-[#b4532e] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      أرشفة الإعلان
                    </button>
                    <button
                      type="button"
                      onClick={() => reportMutation.mutate({ id: r.id, resolution: 'dismissed' })}
                      className="rounded-lg border border-[#c9c1b0] px-3 py-1.5 text-xs font-semibold text-[#4c5750]"
                    >
                      رفض البلاغ
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
        <h2 className="m-0 text-base font-bold text-[#1b211d]">
          طلبات الفحص ورسومها ({inspections?.items.length ?? 0})
        </h2>
        {receipt && receipt.staff === userId && !inspections?.items.some(item => item.feeReceiptRef === receipt.ref) && (
          <p role="status" className="break-all text-sm text-[#295b42]">
            تم تحصيل رسوم فحص {receipt.title}. رقم الإيصال: <bdi dir="ltr">{receipt.ref}</bdi>
          </p>
        )}
        {(inspections?.items.length ?? 0) === 0 ? (
          <p className="m-0 text-xs text-[#4c5750]">لا توجد فحوصات جارية.</p>
        ) : (
          <div className="space-y-2.5">
            {inspections?.items.map((insp) => (
              <div
                key={insp.id}
                className="flex flex-col gap-3 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="text-xs space-y-0.5">
                  <div className="text-sm font-bold text-[#1b211d]">
                    {insp.listingTitle} (<bdi dir="ltr">{insp.sizeLabel}</bdi>)
                  </div>
                  <div className="break-all">رقم الفحص: <bdi dir="ltr">{insp.id}</bdi></div>
                  <div className="text-[#4c5750]">
                    الحالة: {labelOrFallback(INSPECTION_STATUS_LABELS_AR, insp.status)}
                  </div>
                </div>
                <InspectionFeeForm inspection={insp}
                  onReceipt={ref => setReceipt({ staff: userId, title: insp.listingTitle, ref })} />
                {insp.status === 'confirmed_reserved' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        inspectionReportMutation.mutate({
                          id: insp.id,
                          finding: 'match',
                          reportNotes: 'القطعة مطابقة للوصف والقياسات.',
                        })
                      }
                      className="rounded-lg bg-[#295b42] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      مطابقة للوصف
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        inspectionReportMutation.mutate({
                          id: insp.id,
                          finding: 'material_mismatch',
                          reportNotes: 'يوجد اختلاف جوهري في القياس أو الحالة.',
                        })
                      }
                      className="rounded-lg bg-[#b4532e] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      عدم مطابقة جوهري
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
        <h2 className="m-0 text-base font-bold text-[#1b211d]">
          إدارة الطلبات والتسليم ({adminOrders?.items.length ?? 0})
        </h2>
        {(adminOrders?.items.length ?? 0) === 0 ? (
          <p className="m-0 text-xs text-[#4c5750]">لا توجد طلبات مسجلة.</p>
        ) : (
          <div className="space-y-2.5">
            {adminOrders?.items.map((ord) => (
              <div
                key={ord.id}
                className="flex flex-col gap-3 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="text-xs space-y-0.5">
                  <div className="text-sm font-bold text-[#1b211d]">
                    طلب #{ord.id.slice(0, 8)} — <Money agorot={ord.subtotalAgorot} />
                  </div>
                  <div className="text-[#4c5750]">
                    الحالة: {labelOrFallback(ORDER_STATUS_LABELS_AR, ord.status)} • العهدة:{' '}
                    {labelOrFallback(CUSTODY_STATUS_LABELS_AR, ord.custodyStatus)}{' '}
                    {ord.isDisputed ? '• متنازع عليه' : ''}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ord.status !== 'completed' && ord.status !== 'cancelled' && (
                    <>
                      {ord.custodyStatus === 'with_seller' &&
                        ord.status === 'confirmed_preparing' &&
                        ord.fulfillmentMethod !== 'direct_courier' && (
                          <button
                            type="button"
                            onClick={() => arriveHubMutation.mutate(ord.id)}
                            className="rounded-lg border border-[#c9c1b0] bg-[#ffffff] px-3 py-1.5 text-xs font-semibold text-[#1b211d]"
                          >
                            وصول للمركز
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => {
                          const fee = ord.quotedDeliveryFeeAgorot ?? 0;
                          handoverMutation.mutate({
                            orderId: ord.id,
                            custodian: ord.fulfillmentMethod === 'shop_pickup' ? 'shop' : 'courier',
                            deliveryFeeAgorot: fee,
                            totalAgorot: ord.subtotalAgorot + fee,
                          });
                        }}
                        className="rounded-lg bg-[#295b42] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        تسليم وتحصيل نقدي
                      </button>
                    </>
                  )}
                  {ord.status === 'completed' && ord.paymentStatus === 'collected' && !ord.isDisputed && (
                    <button
                      type="button"
                      onClick={() => disputeMutation.mutate(ord.id)}
                      className="rounded-lg border border-[#b4532e]/40 px-3 py-1.5 text-xs font-semibold text-(--accent-terracotta)"
                    >
                      تعليق نزاع
                    </button>
                  )}
                  {ord.status === 'completed' && ord.paymentStatus === 'collected' && (
                    <button
                      type="button"
                      onClick={() => refundMutation.mutate(ord.id)}
                      className="rounded-lg bg-[#b4532e] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      استرداد كامل
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
        <h2 className="m-0 text-base font-bold text-[#1b211d]">
          التسويات الأسبوعية ({adminSettlements?.settlements.length ?? 0})
        </h2>
        {(adminSettlements?.eligibleSellers.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-2">
            {adminSettlements?.eligibleSellers.map((s) => (
              <button
                key={s.sellerId}
                type="button"
                onClick={() => runSettlementMutation.mutate(s.sellerId)}
                className="rounded-lg bg-[#1b211d] px-3 py-1.5 text-xs font-semibold text-white"
              >
                تشغيل تسوية: {s.aliasName}
              </button>
            ))}
          </div>
        )}
        <div className="space-y-2">
          {adminSettlements?.settlements.map((st) => (
            <div
              key={st.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3 text-xs"
            >
              <div>
                <span className="font-bold">{st.shopName ?? st.sellerAlias}</span> — صافي الصرف:{' '}
                <Money agorot={st.netDisbursedAgorot} alwaysDecimals /> (
                {labelOrFallback(SETTLEMENT_STATUS_LABELS_AR, st.status)})
              </div>
              {st.status === 'ready' && (
                <button
                  type="button"
                  onClick={() => markPaidMutation.mutate(st.id)}
                  className="rounded-lg bg-[#295b42] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  تأكيد صرف الدفعة
                </button>
              )}
              {markPaidMutation.variables === st.id && markPaidMutation.error && (
                <div className="w-full text-(--accent-terracotta)">
                  <p role="alert">{markPaidMutation.error.message}</p>
                  <a href="#payment-review" className="underline">مراجعة الدفعات</a>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
      <PaymentReview key={user.id} userId={user.id} canDecide={user.role === 'admin'} />
    </div>
  );
}
