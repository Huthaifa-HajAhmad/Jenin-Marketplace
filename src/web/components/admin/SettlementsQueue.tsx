import { useState } from 'react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { QueueSection } from '@web/components/admin/QueueSection';
import { StaffReceipt } from '@web/components/StaffReceipt';
import { Badge, Button, Money, type BadgeTone } from '@web/components/ui';
import { markSettlementPaid, runWeeklySettlement, type fetchAdminSettlements } from '@web/lib/api';
import { SETTLEMENT_STATUS_LABELS_AR, labelOrFallback } from '@web/lib/formatters';

type Settlements = Awaited<ReturnType<typeof fetchAdminSettlements>>;
type Settlement = Settlements['settlements'][number];

const STATUS_TONES: Record<string, BadgeTone> = { ready: 'info', paid: 'brand', invalidated: 'danger' };

/** One settlement. The row itself holds its button and its error so a failure stays next to the right payout. */
function SettlementRow({
  settlement,
  staffReceipts,
  onPay,
  isPaying,
  error,
}: {
  settlement: Settlement;
  staffReceipts: boolean;
  onPay: (id: string) => void;
  isPaying: boolean;
  error: string | undefined;
}) {
  const [receiptOpen, setReceiptOpen] = useState(false);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 space-y-1 text-caption text-ink-muted">
        <p className="text-subhead font-semibold text-ink">{settlement.shopName ?? settlement.sellerAlias}</p>
        <p className="flex flex-wrap items-center gap-2">
          <span>المستحق <Money agorot={settlement.payableAgorot} showDecimals /></span>
          {settlement.transferFeeAgorot > 0 && (
            <span>· رسوم تحويل <Money agorot={settlement.transferFeeAgorot} showDecimals /></span>
          )}
          <span className="text-subhead font-bold text-brand">صافي الصرف <Money agorot={settlement.netDisbursedAgorot} showDecimals /></span>
          <Badge tone={STATUS_TONES[settlement.status] ?? 'neutral'}>
            {labelOrFallback(SETTLEMENT_STATUS_LABELS_AR, settlement.status)}
          </Badge>
        </p>
      </div>
      {settlement.status === 'ready' &&
        (staffReceipts ? (
          <Button size="sm" variant="secondary" aria-expanded={receiptOpen} onClick={() => setReceiptOpen((v) => !v)}>
            {receiptOpen ? 'إخفاء نموذج الصرف' : 'تأكيد صرف الدفعة'}
          </Button>
        ) : (
          <Button size="sm" disabled={isPaying} onClick={() => onPay(settlement.id)}>
            تأكيد صرف الدفعة
          </Button>
        ))}
      {staffReceipts && receiptOpen && settlement.status === 'ready' && (
        <div className="w-full">
          <StaffReceipt
            label="تأكيد صرف الدفعة"
            amount={settlement.netDisbursedAgorot}
            method={settlement.payoutMethod === 'bank_transfer' ? 'bank' : 'cash'}
            record={(ref) => markSettlementPaid(settlement.id, ref)}
          />
        </div>
      )}
      {error && (
        <div className="w-full space-y-1">
          <ErrorBanner message={error} />
          <a href="#payment-review" className="text-caption font-medium text-ink underline underline-offset-4">مراجعة الدفعات</a>
        </div>
      )}
    </li>
  );
}

export function SettlementsQueue({ data, staffReceipts }: { data: Settlements | undefined; staffReceipts: boolean }) {
  const run = useStaffAction((sellerId: string) => runWeeklySettlement(sellerId));
  const markPaid = useStaffAction((id: string) => markSettlementPaid(id));
  const settlements = data?.settlements ?? [];
  const eligible = data?.eligibleSellers ?? [];

  return (
    <QueueSection id="queue-settlements" title="التسويات الأسبوعية" count={settlements.length}>
      {eligible.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {eligible.map((seller) => (
            <Button
              key={seller.sellerId}
              variant="secondary"
              size="sm"
              disabled={run.isPending}
              onClick={() => run.mutate(seller.sellerId)}
            >
              تشغيل تسوية: {seller.aliasName}
            </Button>
          ))}
        </div>
      )}
      <ErrorBanner message={run.error?.message} />
      {settlements.length === 0 ? (
        <p className="text-caption text-ink-muted">لا توجد تسويات مسجلة.</p>
      ) : (
        <ul className="list-none divide-y divide-line p-0">
          {settlements.map((settlement) => (
            <SettlementRow
              key={settlement.id}
              settlement={settlement}
              staffReceipts={staffReceipts}
              isPaying={markPaid.isPending}
              onPay={(id) => markPaid.mutate(id)}
              error={markPaid.variables === settlement.id ? markPaid.error?.message : undefined}
            />
          ))}
        </ul>
      )}
    </QueueSection>
  );
}
