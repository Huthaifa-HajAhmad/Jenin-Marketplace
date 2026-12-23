import type { StaffReportsBundle } from '@domain/reports/types';
import { Digits, HoursOrNone, MetricRow, RatioText, ReportTitle } from '@web/components/reports/report-card-parts';
import { Card, Money } from '@web/components/ui';

type Reports = StaffReportsBundle['reports'];

/** Report 1: what was sold and what the platform earned from it. */
export function CommercialRevenueCard({ report: c }: { report: Reports['commercial_revenue'] }) {
  return (
    <Card className="space-y-2">
      <ReportTitle n={1} report="commercial_revenue" />
      <div>
        <MetricRow label="المبيعات المدفوعة المكتملة">
          <Digits>{c.completedPaidOrdersCount}</Digits> طلب (<Digits>{c.completedItemsCount}</Digits> قطعة)
        </MetricRow>
        <MetricRow label="إجمالي قيمة المبيعات">
          <Money agorot={c.grossMerchandiseAgorot} />
        </MetricRow>
        <MetricRow label="المبالغ المستردة من المبيعات">
          <Money agorot={c.refundedPrincipalAgorot} />
        </MetricRow>
        <MetricRow label="صافي قيمة المبيعات بعد الاسترداد">
          <Money agorot={c.netMerchandiseAgorot} />
        </MetricRow>
        <MetricRow label="متوسط قيمة الطلب / القطعة">
          <Money agorot={c.averageOrderValueAgorot} /> / <Money agorot={c.averageItemValueAgorot} />
        </MetricRow>
        <MetricRow label="عمولات البيع الذاتي (5%) / «خلّيها علينا» (20%)">
          <Money agorot={c.standardFeeAgorot} /> / <Money agorot={c.managedFeeAgorot} />
        </MetricRow>
        <MetricRow label="رسوم الفحص المحصّلة">
          <Money agorot={c.inspectionFeeRevenueAgorot} />
        </MetricRow>
        <MetricRow label="العمولات المعكوسة">
          <Money agorot={c.reversedCommissionAgorot} />
        </MetricRow>
        <MetricRow label="صافي إيراد الرسوم ومعدل العمولة">
          <Money agorot={c.netFeeRevenueAgorot} /> (<Digits>{c.effectiveTakeRatePct}%</Digits>)
        </MetricRow>
        <MetricRow label="أجور التوصيل المحوّلة">
          <Money agorot={c.passedThroughDeliveryAgorot} />
        </MetricRow>
      </div>
    </Card>
  );
}

/** Report 2: what is on offer now and how fast it sells. */
export function InventoryCard({ report: inv }: { report: Reports['marketplace_inventory'] }) {
  return (
    <Card className="space-y-2">
      <ReportTitle n={2} report="marketplace_inventory" />
      <div>
        <MetricRow label="الإعلانات المتاحة حالياً">
          <Digits>{inv.availableListingsCount}</Digits>
        </MetricRow>
        <MetricRow label="الوحدات الفعلية / المتاحة">
          <Digits>
            {inv.totalPhysicalUnits} / {inv.availableUnits}
          </Digits>
        </MetricRow>
        <MetricRow label="نسبة القطع المباعة">
          <RatioText metric={inv.sellThrough} />
        </MetricRow>
        <MetricRow label="متوسط الزمن حتى البيع">
          <HoursOrNone hours={inv.avgTimeToSaleHours} />
        </MetricRow>
        <MetricRow label="حسب القناة (شخصي / محلات)">
          <Digits>
            {inv.byChannel.personalListings} / {inv.byChannel.merchantListings}
          </Digits>
        </MetricRow>
        <MetricRow label="حسب الخدمة (بيع بنفسك / خلّيها علينا)">
          <Digits>
            {inv.byServiceMode.selfListings} / {inv.byServiceMode.managedListings}
          </Digits>
        </MetricRow>
      </div>
    </Card>
  );
}

/** Report 3: how many people use the marketplace and come back. */
export function RetentionCard({ report: ret }: { report: Reports['buyer_seller_retention'] }) {
  return (
    <Card className="space-y-2">
      <ReportTitle n={3} report="buyer_seller_retention" />
      <div>
        <MetricRow label="الحسابات المسجّلة">
          <Digits>{ret.registeredAccountsCount}</Digits>
        </MetricRow>
        <MetricRow label="البائعون النشطون (لديهم مخزون)">
          <Digits>{ret.activeSellersCount}</Digits>
        </MetricRow>
        <MetricRow label="المحلات المشاركة المعتمدة">
          <Digits>{ret.participatingMerchantsCount}</Digits>
        </MetricRow>
        <MetricRow label="المشترون المتكررون">
          <RatioText metric={ret.repeatBuyerRate} />
        </MetricRow>
        <MetricRow label="متوسط رضا العملاء (التقييمات العامة)">
          {ret.averageSellerRating !== null ? (
            <>
              <Digits>{ret.averageSellerRating} / 5</Digits> (<Digits>{ret.revealedPublicReviewsCount}</Digits> تقييم)
            </>
          ) : (
            'لا توجد تقييمات مكشوفة'
          )}
        </MetricRow>
      </div>
    </Card>
  );
}
