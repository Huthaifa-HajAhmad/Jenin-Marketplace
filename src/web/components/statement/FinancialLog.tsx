import { useState } from 'react';
import { Receipt } from 'lucide-react';
import { Badge, Button, Card, Money, Segmented, type BadgeTone } from '@web/components/ui';
import type { SellerStatementResponse } from '@web/lib/api';
import {
  LEDGER_ENTRY_LABELS_AR,
  SETTLEMENT_STATUS_LABELS_AR,
  formatPalestineDate,
  labelOrFallback,
} from '@web/lib/formatters';

type LogTab = 'payouts' | 'entries';
type Payout = SellerStatementResponse['payouts'][number];
type Entry = SellerStatementResponse['entries'][number];

const PAYOUT_TONES: Record<Payout['status'], BadgeTone> = { ready: 'info', paid: 'brand', invalidated: 'danger' };

function PayoutRow({ payout, highlighted }: { payout: Payout; highlighted: boolean }) {
  return (
    <li
      id={`payout-${payout.id}`}
      className={`flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0 ${
        highlighted ? 'rounded-tile bg-info-soft/40 px-3' : ''
      }`}
    >
      <div className="min-w-0 space-y-tight text-caption text-ink-muted">
        <p className="text-subhead font-semibold text-ink">
          <Money agorot={payout.netDisbursedAgorot} showDecimals />
        </p>
        <p>
          {payout.payoutMethod === 'cash_shop' ? (
            'استلام نقدي'
          ) : (
            <>تحويل بنكي، عمولة التحويل <Money agorot={payout.transferFeeAgorot} /></>
          )}
          {' · '}
          {formatPalestineDate(payout.paidAt ?? payout.createdAt)}
        </p>
        {payout.status === 'paid' && payout.payoutReceiptRef && (
          <p>إيصال: <bdi dir="ltr">{payout.payoutReceiptRef}</bdi></p>
        )}
        {payout.status === 'invalidated' && payout.invalidationReason && <p>{payout.invalidationReason}</p>}
      </div>
      <Badge tone={PAYOUT_TONES[payout.status]}>{labelOrFallback(SETTLEMENT_STATUS_LABELS_AR, payout.status)}</Badge>
    </li>
  );
}

function EntryRow({ entry }: { entry: Entry }) {
  return (
    <li className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 text-caption">
        <p className="text-subhead text-ink">{entry.descriptionAr}</p>
        <p className="text-ink-muted">{labelOrFallback(LEDGER_ENTRY_LABELS_AR, entry.entryType)}</p>
      </div>
      <span className={`text-subhead font-semibold ${entry.amountAgorot < 0 ? 'text-danger' : 'text-brand'}`}>
        <Money agorot={entry.amountAgorot} showDecimals />
      </span>
    </li>
  );
}

/** Two tabs: payouts made to the seller, and every change to the balance. */
export function FinancialLog({
  data,
  highlightSettlementId,
}: {
  data: SellerStatementResponse;
  highlightSettlementId?: string | null;
}) {
  const [tab, setTab] = useState<LogTab>('payouts');
  const [limit, setLimit] = useState(8);
  const shownPayouts = data.payouts.slice(0, limit);
  if (highlightSettlementId) {
    const target = data.payouts.find((p) => p.id === highlightSettlementId);
    if (target && !shownPayouts.some((p) => p.id === target.id)) shownPayouts.push(target);
  }
  return (
    <Card aria-labelledby="financial-log-title" className="space-y-group">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="financial-log-title" className="flex items-center gap-2 text-heading font-semibold text-ink">
          <Receipt className="size-5 text-brand" aria-hidden="true" />
          السجل المالي
        </h2>
        <Segmented
          mode="tabs"
          label="السجل المالي"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'payouts', label: 'سجل الدفعات' },
            { value: 'entries', label: 'حركات الرصيد' },
          ]}
        />
      </div>
      <div role="tabpanel" aria-label="سجل الدفعات" hidden={tab !== 'payouts'} className="space-y-3">
        {data.payouts.length === 0 ? (
          <p className="text-caption text-ink-muted">لا توجد دفعات بعد.</p>
        ) : (
          <>
            <ul className="list-none divide-y divide-line p-0">
              {shownPayouts.map((payout) => (
                <PayoutRow key={payout.id} payout={payout} highlighted={payout.id === highlightSettlementId} />
              ))}
            </ul>
            {data.payouts.length > limit && (
              <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 10)} fullWidthOnMobile>
                عرض المزيد
              </Button>
            )}
          </>
        )}
      </div>
      <div role="tabpanel" aria-label="حركات الرصيد" hidden={tab !== 'entries'} className="space-y-3">
        {data.entries.length === 0 ? (
          <p className="text-caption text-ink-muted">لا توجد حركات مالية بعد.</p>
        ) : (
          <>
            <ul className="list-none divide-y divide-line p-0">
              {data.entries.slice(0, limit).map((entry) => <EntryRow key={entry.id} entry={entry} />)}
            </ul>
            {data.entries.length > limit && (
              <Button variant="secondary" size="sm" onClick={() => setLimit((n) => n + 10)} fullWidthOnMobile>
                عرض المزيد
              </Button>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
