import { CATEGORY_SPECS, type AllowedCategory } from '@domain/listings/rules';
import type { StaffReportsBundle } from '@domain/reports/types';
import { BreakdownBadges, Digits, MetricRow, RatioText, ReportTitle } from '@web/components/reports/report-card-parts';
import { Badge, Card, Money } from '@web/components/ui';

type Reports = StaffReportsBundle['reports'];
type CashReport = Reports['cash_settlement_reconciliation'];

const CUSTODIAN_LABELS_AR: Record<string, string> = {
  shop: 'المحل / المركز',
  courier: 'شركة التوصيل',
  bank: 'تحويل بنكي',
};

/** Expected, collected and missing cash for one holder (shop, courier or bank). */
function CustodianTile({ row }: { row: CashReport['byCustodian'][number] }) {
  return (
    <div className="space-y-1 rounded-tile bg-sunken p-3 text-caption">
      <div className="flex items-center justify-between font-semibold text-ink">
        <span>{CUSTODIAN_LABELS_AR[row.custodian] ?? row.custodian}</span>
        <bdi dir="ltr" className="tabular-nums text-ink-muted">
          ({row.eventsCount})
        </bdi>
      </div>
      <div className="text-ink-muted">
        المتوقع: <Money agorot={row.expectedAgorot} className="font-semibold text-ink" />
      </div>
      <div className="text-ink-muted">
        المحصّل: <Money agorot={row.actualAgorot} className="font-semibold text-ink" />
      </div>
      <div className="text-ink-muted">
        الفرق:{' '}
        <Money
          agorot={row.varianceAgorot}
          className={`font-semibold ${row.varianceAgorot !== 0 ? 'text-accent' : 'text-brand'}`}
        />
      </div>
    </div>
  );
}

function CashTotals({ cash }: { cash: CashReport }) {
  return (
    <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
      <div>
        <MetricRow label="النقد المتوقع / المحصّل فعلياً">
          <Money agorot={cash.expectedCashAgorot} /> / <Money agorot={cash.actualCashAgorot} />
        </MetricRow>
        <MetricRow label="فروقات الصندوق والتوصيل">
          <Money agorot={cash.cashVarianceAgorot} />
        </MetricRow>
        <MetricRow label="عدد حركات التحصيل">
          <Digits>{cash.cashEventsCount}</Digits>
        </MetricRow>
      </div>
      <div>
        <MetricRow label="التسويات الأسبوعية (مدفوعة / جاهزة / ملغاة)">
          <Digits>
            {cash.settlements.paidCount} / {cash.settlements.readyCount} / {cash.settlements.invalidatedCount}
          </Digits>
        </MetricRow>
        <MetricRow label="صافي المبالغ المصروفة للبائعين">
          <Money agorot={cash.settlements.totalNetDisbursedAgorot} />
        </MetricRow>
        <MetricRow label="فروقات مطابقة التسويات (غير مطابقة)">
          <Money agorot={cash.settlements.totalReconciliationDiffAgorot} /> (
          <Digits>{cash.settlements.unreconciledCount}</Digits>)
        </MetricRow>
      </div>
    </div>
  );
}

/** Report 7: whether the cash collected matches what the orders and payouts say. */
export function CashReconciliationCard({ report: cash }: { report: CashReport }) {
  return (
    <Card className="space-y-3 lg:col-span-2">
      <ReportTitle n={7} report="cash_settlement_reconciliation" />
      <CashTotals cash={cash} />
      {cash.byCustodian.length > 0 && (
        <div className="space-y-2 border-t border-line pt-3">
          <div className="text-caption font-semibold text-ink">تفصيل النقد حسب الجهة الحافظة</div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {cash.byCustodian.map((row) => (
              <CustodianTile key={row.custodian} row={row} />
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

/** Report 9: donation totals only, never who gave or received. */
export function DonationsCard({ report: don }: { report: Reports['anonymous_donations'] }) {
  return (
    <Card className="space-y-3 bg-donation-soft/50 lg:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ReportTitle n={9} report="anonymous_donations" />
        <Badge tone="donation">إحصاءات مجمّعة — بلا هويات</Badge>
      </div>
      <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
        <div>
          <MetricRow label="إعلانات التبرع النشطة / الإجمالية">
            <Digits>
              {don.activeDonationListingsCount} / {don.totalDonationListingsCount}
            </Digits>
          </MetricRow>
          <MetricRow label="عدد المتبرعين المشاركين">
            <Digits>{don.participatingDonorsCount}</Digits>
          </MetricRow>
          <MetricRow label="عدد مقدّمي الطلبات">
            <Digits>{don.uniqueRequestersCount}</Digits>
          </MetricRow>
        </div>
        <div>
          <MetricRow label="الطلبات (قيد الانتظار / مختارة / مكتملة)">
            <Digits>
              {don.pendingRequestsCount} / {don.selectedRequestsCount} / {don.completedDonationsCount}
            </Digits>
          </MetricRow>
          <MetricRow label="نسبة إتمام التبرعات">
            <RatioText metric={don.completionRate} />
          </MetricRow>
        </div>
      </div>
      <BreakdownBadges
        title="التوزيع حسب التصنيف"
        tone="donation"
        items={don.byCategory.map((cat) => ({
          key: cat.category,
          label: CATEGORY_SPECS[cat.category as AllowedCategory]?.labelAr ?? cat.category,
          value: `${cat.completedCount} / ${cat.listingsCount}`,
        }))}
      />
    </Card>
  );
}
