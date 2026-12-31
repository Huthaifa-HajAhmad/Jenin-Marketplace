import { ReferenceCopy } from '@web/components/ReferenceCopy';
import { useState } from 'react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { QueueList, QueueRow, QueueSection } from '@web/components/admin/QueueSection';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { Button, Money } from '@web/components/ui';
import { recordCourierRemittance, type fetchCourierCash } from '@web/lib/api';
import { formatPalestineDate } from '@web/lib/formatters';

export type CourierCashItem = Awaited<ReturnType<typeof fetchCourierCash>>['items'][number];

function CourierCashRow({ item }: { item: CourierCashItem }) {
  const receive = useStaffAction(() => recordCourierRemittance(item.orderId));
  return (
    <QueueRow
      isLeaving={receive.isPending}
      details={
        <>
          <p className="text-subhead font-semibold text-ink"><bdi>{item.titleAr}</bdi></p>
          <p className="text-subhead font-bold text-brand">لدى المندوب <Money agorot={item.amountAgorot} /></p>
          <p>
            المشتري: <bdi>{item.buyerAlias}</bdi> · <ReferenceCopy id={item.orderId} /> · دفع في {formatPalestineDate(item.collectedAt)}
          </p>
        </>
      }
      actions={<Button size="sm" disabled={receive.isPending} onClick={() => receive.mutate()}>وصل المبلغ إلى المحل</Button>}
      footer={receive.error && <ErrorBanner message={receive.error.message} />}
    />
  );
}

/** Money that buyers already paid to a courier. Staff record each amount when the courier hands it over. */
export function CourierCashQueue({ items }: { items: readonly CourierCashItem[] }) {
  const [confirmBatch, setConfirmBatch] = useState(false);
  const receiveAll = useStaffAction(async () => {
    for (const item of items) await recordCourierRemittance(item.orderId);
  });
  return (
    <QueueSection id="queue-courier-cash" title="نقود مع التوصيل" count={items.length}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption text-ink-muted">
          المجموع: <Money agorot={items.reduce((sum, item) => sum + item.amountAgorot, 0)} />
        </p>
        {items.length > 1 && (
          confirmBatch ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={receiveAll.isPending} onClick={() => { setConfirmBatch(false); receiveAll.mutate(); }}>تأكيد استلام الكل للمحل</Button>
              <Button variant="secondary" size="sm" disabled={receiveAll.isPending} onClick={() => setConfirmBatch(false)}>تراجع</Button>
            </div>
          ) : (
            <Button variant="secondary" size="sm" disabled={receiveAll.isPending} onClick={() => setConfirmBatch(true)}>استلام الكل للمحل</Button>
          )
        )}
      </div>
      <ErrorBanner message={receiveAll.error?.message} />
      <QueueList>{items.map((item) => <CourierCashRow key={item.orderId} item={item} />)}</QueueList>
    </QueueSection>
  );
}
