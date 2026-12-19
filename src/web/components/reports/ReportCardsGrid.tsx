import type { RatioMetric, ReportKey, StaffReportsBundle } from '@domain/reports/types';
import { REPORT_TITLES_AR } from '@domain/reports/types';
import { Money } from '@web/components/Badges';

interface ReportCardsGridProps {
  reports: StaffReportsBundle['reports'];
  selectedReport: ReportKey | 'all';
}

function RatioText({ metric }: { metric: RatioMetric }) {
  return (
    <span className="font-semibold text-[#1b211d]">
      {metric.ratePct}% ({metric.numerator} / {metric.denominator})
    </span>
  );
}

function MetricRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-[#f0ece3] py-1.5 text-xs last:border-b-0">
      <span className="text-[#4c5750]">{label}</span>
      <span className="font-semibold text-[#1b211d]">{children}</span>
    </div>
  );
}

export function ReportCardsGrid({ reports, selectedReport }: ReportCardsGridProps) {
  const show = (key: ReportKey) => selectedReport === 'all' || selectedReport === key;
  const c = reports.commercial_revenue;
  const inv = reports.marketplace_inventory;
  const ret = reports.buyer_seller_retention;
  const del = reports.delivery_sla_refusals;
  const insp = reports.inspection_rates;
  const dsp = reports.disputes_refunds;
  const cash = reports.cash_settlement_reconciliation;
  const don = reports.anonymous_donations;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {show('commercial_revenue') && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-2">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">
            1. {REPORT_TITLES_AR.commercial_revenue}
          </h2>
          <MetricRow label="المبيعات المدفوعة المكتملة">
            {c.completedPaidOrdersCount} طلب ({c.completedItemsCount} قطعة)
          </MetricRow>
          <MetricRow label="إجمالي قيمة البضائع (GMV)">
            <Money agorot={c.grossMerchandiseAgorot} />
          </MetricRow>
          <MetricRow label="صافي قيمة البضائع بعد الاسترداد">
            <Money agorot={c.netMerchandiseAgorot} />
          </MetricRow>
          <MetricRow label="متوسط قيمة الطلب / القطعة">
            <Money agorot={c.averageOrderValueAgorot} /> / <Money agorot={c.averageItemValueAgorot} />
          </MetricRow>
          <MetricRow label="عمولات عادية (5%) / بالنيابة (20%)">
            <Money agorot={c.standardFeeAgorot} /> / <Money agorot={c.managedFeeAgorot} />
          </MetricRow>
          <MetricRow label="رسوم الفحص المحصّلة">
            <Money agorot={c.inspectionFeeRevenueAgorot} />
          </MetricRow>
          <MetricRow label="صافي إيراد الرسوم ومعدل العمولة">
            <Money agorot={c.netFeeRevenueAgorot} /> ({c.effectiveTakeRatePct}%)
          </MetricRow>
        </section>
      )}

      {show('marketplace_inventory') && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-2">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">
            2. {REPORT_TITLES_AR.marketplace_inventory}
          </h2>
          <MetricRow label="الإعلانات المتاحة حالياً">{inv.availableListingsCount}</MetricRow>
          <MetricRow label="الوحدات الفعلية / المتاحة">
            {inv.totalPhysicalUnits} / {inv.availableUnits}
          </MetricRow>
          <MetricRow label="معدل التصريف (Sell-through)">
            <RatioText metric={inv.sellThrough} />
          </MetricRow>
          <MetricRow label="متوسط الزمن حتى البيع">
            {inv.avgTimeToSaleHours !== null ? `${inv.avgTimeToSaleHours} ساعة` : 'غير متوفر بعد'}
          </MetricRow>
          <MetricRow label="حسب القناة (شخصي / محلات)">
            {inv.byChannel.personalListings} / {inv.byChannel.merchantListings}
          </MetricRow>
          <MetricRow label="حسب الخدمة (بيع بنفسك / خلّيها علينا)">
            {inv.byServiceMode.selfListings} / {inv.byServiceMode.managedListings}
          </MetricRow>
        </section>
      )}

      {show('buyer_seller_retention') && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-2">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">
            3. {REPORT_TITLES_AR.buyer_seller_retention}
          </h2>
          <MetricRow label="الحسابات المسجّلة">{ret.registeredAccountsCount}</MetricRow>
          <MetricRow label="البائعون النشطون (لديهم مخزون)">{ret.activeSellersCount}</MetricRow>
          <MetricRow label="المحلات المشاركة المعتمدة">{ret.participatingMerchantsCount}</MetricRow>
          <MetricRow label="المشترون المتكررون">
            <RatioText metric={ret.repeatBuyerRate} />
          </MetricRow>
          <MetricRow label="متوسط رضا العملاء (التقييمات العامة)">
            {ret.averageSellerRating !== null
              ? `${ret.averageSellerRating} / 5 (${ret.revealedPublicReviewsCount} تقييم)`
              : 'لا توجد تقييمات مكشوفة'}
          </MetricRow>
        </section>
      )}

      {show('delivery_sla_refusals') && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-2">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">
            4. {REPORT_TITLES_AR.delivery_sla_refusals}
          </h2>
          <MetricRow label="نسبة نجاح التسليم">
            <RatioText metric={del.deliverySuccessRate} />
          </MetricRow>
          <MetricRow label="استلام محل / توصيل مجمّع / شركة مباشرة">
            {del.shopPickupCompletedCount} / {del.hubDeliveryCompletedCount} /{' '}
            {del.directCourierCompletedCount}
          </MetricRow>
          <MetricRow label="نسبة الإلغاء">
            <RatioText metric={del.cancellationRate} />
          </MetricRow>
          <MetricRow label="تأكيدات بائع متأخرة">{del.lateSellerConfirmationsCount}</MetricRow>
          <MetricRow label="متوسط زمن التجهيز">
            {del.avgPreparationHours !== null ? `${del.avgPreparationHours} ساعة` : 'غير متوفر بعد'}
          </MetricRow>
          <MetricRow label="رفض غير مبرر / رفض مبرر / عدم حضور">
            {del.refusals.unjustifiedRefusals} / {del.refusals.justifiedRefusals} /{' '}
            {del.refusals.noShows}
          </MetricRow>
        </section>
      )}

      {show('inspection_rates') && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-2">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">
            5. {REPORT_TITLES_AR.inspection_rates}
          </h2>
          <MetricRow label="إجمالي طلبات الفحص / المكتملة">
            {insp.totalRequestsCount} / {insp.completedReportsCount}
          </MetricRow>
          <MetricRow label="نسبة نجاح الفحص (مطابق أو عيب معلن)">
            <RatioText metric={insp.passRate} />
          </MetricRow>
          <MetricRow label="نسبة عدم المطابقة الجوهرية">
            <RatioText metric={insp.mismatchRate} />
          </MetricRow>
          <MetricRow label="قرار المشتري (أكمل / تراجع / انتهت المهلة)">
            {insp.buyerProceededCount} / {insp.buyerDeclinedCount} / {insp.expiredCount}
          </MetricRow>
          <MetricRow label="رسوم الفحص المحصّلة">
            <Money agorot={insp.collectedInspectionFeesAgorot} />
          </MetricRow>
        </section>
      )}

      {show('disputes_refunds') && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-2">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">
            6. {REPORT_TITLES_AR.disputes_refunds}
          </h2>
          <MetricRow label="إجمالي النزاعات (مفتوحة / محسومة)">
            {dsp.totalDisputesCount} ({dsp.openDisputesCount} / {dsp.resolvedDisputesCount})
          </MetricRow>
          <MetricRow label="معدل النزاعات من الطلبات المكتملة">
            <RatioText metric={dsp.disputeRate} />
          </MetricRow>
          <MetricRow label="المبالغ المعلّقة حالياً بسبب نزاع">
            <Money agorot={dsp.activeDisputedHeldAgorot} />
          </MetricRow>
          <MetricRow label="إجمالي الاستردادات (قيمة البضائع / التوصيل)">
            <Money agorot={dsp.totalRefundedPrincipalAgorot} /> /{' '}
            <Money agorot={dsp.totalDeliveryRefundedAgorot} />
          </MetricRow>
          <MetricRow label="العمولات المعكوسة بسبب الاسترداد">
            <Money agorot={dsp.totalCommissionReversedAgorot} />
          </MetricRow>
        </section>
      )}

      {show('cash_settlement_reconciliation') && (
        <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-2">
          <h2 className="m-0 text-base font-bold text-[#1b211d]">
            7. {REPORT_TITLES_AR.cash_settlement_reconciliation}
          </h2>
          <MetricRow label="النقد المتوقع / المحصّل فعلياً">
            <Money agorot={cash.expectedCashAgorot} /> / <Money agorot={cash.actualCashAgorot} />
          </MetricRow>
          <MetricRow label="فروقات الصندوق والتوصيل">
            <Money agorot={cash.cashVarianceAgorot} />
          </MetricRow>
          <MetricRow label="التسويات الأسبوعية (مدفوعة / جاهزة / ملغاة)">
            {cash.settlements.paidCount} / {cash.settlements.readyCount} /{' '}
            {cash.settlements.invalidatedCount}
          </MetricRow>
          <MetricRow label="صافي المبالغ المصروفة للبائعين">
            <Money agorot={cash.settlements.totalNetDisbursedAgorot} />
          </MetricRow>
          <MetricRow label="فروقات مطابقة التسويات (سجلات غير مطابقة)">
            <Money agorot={cash.settlements.totalReconciliationDiffAgorot} /> (
            {cash.settlements.unreconciledCount})
          </MetricRow>
        </section>
      )}

      {show('anonymous_donations') && (
        <section className="rounded-2xl border border-[#295b42]/30 bg-[#f6fbf8] p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 text-base font-bold text-[#1b211d]">
              9. {REPORT_TITLES_AR.anonymous_donations}
            </h2>
            <span className="rounded-full bg-[#eaf3ee] px-2.5 py-0.5 text-[11px] font-semibold text-[#295b42]">
              إحصاءات مجهولة — بلا هويات
            </span>
          </div>
          <p className="m-0 text-[11px] text-[#4c5750]">
            تُعرض أرقام مجمّعة فقط لحماية خصوصية المتبرعين والمستفيدين دون أي أسماء أو عناوين أو تفاصيل قطع.
          </p>
          <MetricRow label="إعلانات التبرع النشطة / الإجمالية">
            {don.activeDonationListingsCount} / {don.totalDonationListingsCount}
          </MetricRow>
          <MetricRow label="عدد المتبرعين المشاركين (مجمّع)">{don.participatingDonorsCount}</MetricRow>
          <MetricRow label="الطلبات (قيد الانتظار / مختارة / مكتملة)">
            {don.pendingRequestsCount} / {don.selectedRequestsCount} / {don.completedDonationsCount}
          </MetricRow>
          <MetricRow label="نسبة إتمام التبرعات">
            <RatioText metric={don.completionRate} />
          </MetricRow>
        </section>
      )}
    </div>
  );
}
