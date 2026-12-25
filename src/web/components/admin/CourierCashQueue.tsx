import { ErrorBanner } from '@web/components/admin/Banners';
import { QueueList, QueueRow, QueueSection } from '@web/components/admin/QueueSection';
import { useStaffAction } from '@web/components/admin/staff-actions';
import { Button, Money } from '@web/components/ui';
import { recordCourierRemittance, type fetchCourierCash } from '@web/lib/api';
import { formatPalestineDate, shortReference } from '@web/lib/formatters';

export type CourierCashItem = Awaited<ReturnType<typeof fetchCourierCash>>['items'][number];

function CourierCashRow({ item }: { item: CourierCashItem }) {
  const receive = useStaffAction(() => recordCourierRemittance(item.orderId));
  return (
    <QueueRow
      isLeaving={receive.isPending}
      details={
        <>
          <p className="text-subhead font-semibold text-ink"><bdi>{item.titleAr}</bdi> · <Money agorot={item.amountAgorot} /></p>
          <p>
            <bdi>{item.buyerAlias}</bdi> · <bdi dir="ltr">{shortReference(item.orderId)}</bdi> · دفع في {formatPalestineDate(item.collectedAt)}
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
  return (
    <QueueSection id="queue-courier-cash" title="نقود مع التوصيل" count={items.length}>
      <p className="text-caption text-ink-muted">
        المجموع: <Money agorot={items.reduce((sum, item) => sum + item.amountAgorot, 0)} />
      </p>
      <QueueList>{items.map((item) => <CourierCashRow key={item.orderId} item={item} />)}</QueueList>
    </QueueSection>
  );
}
