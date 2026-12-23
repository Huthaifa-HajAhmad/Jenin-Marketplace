import { DISPUTE_REASON_LABELS_AR, DISPUTE_REMEDY_LABELS_AR, type DisputeReason, type DisputeRemedy } from '@domain/disputes/rules';
import type { StaffReportsBundle } from '@domain/reports/types';
import {
  BreakdownBadges,
  Digits,
  HoursOrNone,
  MetricRow,
  RatioText,
  ReportTitle,
} from '@web/components/reports/report-card-parts';
import { Card, Money } from '@web/components/ui';

type Reports = StaffReportsBundle['reports'];

/** Report 4: whether orders reach buyers, on time, and how often they are refused. */
export function DeliveryCard({ report: del }: { report: Reports['delivery_sla_refusals'] }) {
  return (
    <Card className="space-y-2">
      <ReportTitle n={4} report="delivery_sla_refusals" />
      <div>
        <MetricRow label="نسبة نجاح التسليم">
          <RatioText metric={del.deliverySuccessRate} />
        </MetricRow>
        <MetricRow label="استلام محل / توصيل مجمّع / شركة مباشرة">
          <Digits>
            {del.shopPickupCompletedCount} / {del.hubDeliveryCompletedCount} / {del.directCourierCompletedCount}
          </Digits>
        </MetricRow>
        <MetricRow label="نسبة الإلغاء">
          <RatioText metric={del.cancellationRate} />
        </MetricRow>
        <MetricRow label="تأكيدات بائع متأخرة">
          <Digits>{del.lateSellerConfirmationsCount}</Digits>
        </MetricRow>
        <MetricRow label="متوسط زمن التجهيز">
          <HoursOrNone hours={del.avgPreparationHours} />
        </MetricRow>
        <MetricRow label="رفض غير مبرر / رفض مبرر / عدم حضور">
          <Digits>
            {del.refusals.unjustifiedRefusals} / {del.refusals.justifiedRefusals} / {del.refusals.noShows}
          </Digits>
        </MetricRow>
      </div>
    </Card>
  );
}

/** Report 5: paid inspections and what they found. */
export function InspectionCard({ report: insp }: { report: Reports['inspection_rates'] }) {
  return (
    <Card className="space-y-2">
      <ReportTitle n={5} report="inspection_rates" />
      <div>
        <MetricRow label="إجمالي طلبات الفحص / المكتملة">
          <Digits>
            {insp.totalRequestsCount} / {insp.completedReportsCount}
          </Digits>
        </MetricRow>
        <MetricRow label="النتائج (مطابق / عيب معلن / عدم مطابقة)">
          <Digits>
            {insp.matchCount} / {insp.disclosedFlawCount} / {insp.materialMismatchCount}
          </Digits>
        </MetricRow>
        <MetricRow label="نسبة نجاح الفحص">
          <RatioText metric={insp.passRate} />
        </MetricRow>
        <MetricRow label="نسبة عدم المطابقة الجوهرية">
          <RatioText metric={insp.mismatchRate} />
        </MetricRow>
        <MetricRow label="قرار المشتري (أكمل / تراجع / انتهت المهلة)">
          <Digits>
            {insp.buyerProceededCount} / {insp.buyerDeclinedCount} / {insp.expiredCount}
          </Digits>
        </MetricRow>
        <MetricRow label="دافع رسوم الفحص (المشتري / البائع)">
          <Digits>
            {insp.feePayerBreakdown.requesterPaidCount} / {insp.feePayerBreakdown.sellerPaidCount}
          </Digits>
        </MetricRow>
        <MetricRow label="رسوم الفحص المحصّلة">
          <Money agorot={insp.collectedInspectionFeesAgorot} />
        </MetricRow>
      </div>
    </Card>
  );
}

/** Report 6: complaints, refunds and how they were settled. */
export function DisputesCard({ report: dsp }: { report: Reports['disputes_refunds'] }) {
  return (
    <Card className="space-y-3">
      <ReportTitle n={6} report="disputes_refunds" />
      <div>
        <MetricRow label="إجمالي النزاعات (مفتوحة / محسومة)">
          <Digits>
            {dsp.totalDisputesCount} ({dsp.openDisputesCount} / {dsp.resolvedDisputesCount})
          </Digits>
        </MetricRow>
        <MetricRow label="النزاعات المستأنفة">
          <Digits>{dsp.appealedDisputesCount}</Digits>
        </MetricRow>
        <MetricRow label="معدل النزاعات من الطلبات المكتملة">
          <RatioText metric={dsp.disputeRate} />
        </MetricRow>
        <MetricRow label="المبالغ المعلّقة حالياً بسبب نزاع">
          <Money agorot={dsp.activeDisputedHeldAgorot} />
        </MetricRow>
        <MetricRow label="إجمالي الاستردادات (قيمة البضائع / التوصيل)">
          <Money agorot={dsp.totalRefundedPrincipalAgorot} /> / <Money agorot={dsp.totalDeliveryRefundedAgorot} />
        </MetricRow>
        <MetricRow label="العمولات المعكوسة بسبب الاسترداد">
          <Money agorot={dsp.totalCommissionReversedAgorot} />
        </MetricRow>
      </div>
      <BreakdownBadges
        title="التوزيع حسب السبب"
        tone="neutral"
        items={dsp.byReason.map((item) => ({
          key: item.reason,
          label: DISPUTE_REASON_LABELS_AR[item.reason as DisputeReason] ?? item.reason,
          value: item.count,
        }))}
      />
      <BreakdownBadges
        title="التوزيع حسب الحل"
        tone="brand"
        items={dsp.byRemedy.map((item) => ({
          key: item.remedy,
          label: DISPUTE_REMEDY_LABELS_AR[item.remedy as DisputeRemedy] ?? item.remedy,
          value: item.count,
        }))}
      />
    </Card>
  );
}
