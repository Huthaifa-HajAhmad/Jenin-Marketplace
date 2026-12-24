import type { ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { Card, Money } from '@web/components/ui';
import type { SellerStatementResponse } from '@web/lib/api';

function StatTile({ label, children, caption }: { label: string; children: ReactNode; caption?: ReactNode }) {
  return (
    <div className="space-y-1 rounded-tile bg-sunken p-3">
      <p className="text-caption text-ink-muted">{label}</p>
      <p className="text-heading font-semibold text-ink">{children}</p>
      {caption && <p className="text-caption text-ink-muted">{caption}</p>}
    </div>
  );
}

/** Shown when refunds or fees after an earlier payout left the seller owing money; it comes off future earnings. */
export function RecoverableNotice({ summary }: { summary: SellerStatementResponse['summary'] }) {
  const recoverableAgorot = summary.recoverableFromSellerAgorot ?? Math.max(0, -summary.rawEligibleNetAgorot);
  if (recoverableAgorot <= 0) return null;
  return (
    <div className="flex items-start gap-2 rounded-control bg-accent-soft px-3 py-2.5 text-caption font-medium text-accent">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        يوجد رصيد تسوية سالب مستحق الاسترداد قدره <Money agorot={recoverableAgorot} showDecimals /> بسبب استرداد أو رسوم
        بعد صرف دفعة سابقة، وسيُخصم من الأرباح القادمة.
      </span>
    </div>
  );
}

export function PayableCard({ eligiblePayableAgorot }: { eligiblePayableAgorot: number }) {
  return (
    <Card tier="raised" aria-labelledby="payable-title" className="space-y-1">
      <h2 id="payable-title" className="text-subhead font-medium text-ink-muted">المبلغ المستحق</h2>
      <p className="text-display font-bold text-ink">
        <Money agorot={eligiblePayableAgorot} showDecimals />
      </p>
      <p className="text-caption text-ink-muted">بعد خصم العمولات والرسوم</p>
    </Card>
  );
}

/** Held balance, next payout, total sales and total fees. */
export function StatementTiles({ data: { summary, nextPayout, entries } }: { data: SellerStatementResponse }) {
  const heldAgorot = summary.pendingEligibilityAgorot + summary.disputedHeldAgorot;
  // The summary counts a commission only once its sale is released, but total sales count at once. Add the
  // waiting commissions, so both totals describe the same sales.
  const waitingCommissionAgorot = entries
    .filter((entry) => entry.entryType.includes('commission') && entry.eligibleAt > summary.cutoffIso)
    .reduce((sum, entry) => sum + entry.amountAgorot, 0);
  const commissionAgorot = summary.commissionNetAgorot + waitingCommissionAgorot;
  const feesAgorot = commissionAgorot + summary.inspectionDeductionsAgorot + summary.inboundDeductionsAgorot;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(8.25rem,34%)),1fr))] gap-3 lg:grid-cols-4">
      <StatTile
        label="الرصيد المعلّق"
        caption={
          summary.disputedHeldAgorot > 0
            ? <>منها متنازع عليه <Money agorot={summary.disputedHeldAgorot} showDecimals /></>
            : 'يصبح مستحقاً بعد انتهاء مهلة الإرجاع'
        }
      >
        <span className={heldAgorot > 0 ? 'text-accent' : 'text-ink'}>
          <Money agorot={heldAgorot} showDecimals />
        </span>
      </StatTile>
      <StatTile
        label="الدفعة القادمة"
        caption={nextPayout?.payoutMethod === 'bank_transfer' ? 'تحويل بنكي' : nextPayout ? 'نقداً من المحل' : undefined}
      >
        <Money agorot={nextPayout ? nextPayout.netDisbursedAgorot : summary.eligiblePayableAgorot} showDecimals />
      </StatTile>
      <StatTile
        label="إجمالي المبيعات"
        caption={summary.refundedAgorot > 0 ? <>المُستردات <Money agorot={summary.refundedAgorot} showDecimals /></> : undefined}
      >
        <Money agorot={summary.grossRecordedAgorot} showDecimals />
      </StatTile>
      <StatTile
        label="العمولات والرسوم"
        caption={<>عمولة <Money agorot={commissionAgorot} showDecimals /> · فحص <Money agorot={summary.inspectionDeductionsAgorot} showDecimals /></>}
      >
        <Money agorot={feesAgorot} showDecimals />
      </StatTile>
    </div>
  );
}
