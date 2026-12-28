import { Badge, Card } from '@web/components/ui';
import type { AdminDonationDeliveryItem } from '@web/lib/donation-api';
import { formatPalestineDateTime } from '@web/lib/formatters';

const STATUS_LABELS: Record<string, string> = {
  selected: 'محجوز للتوصيل',
  completed: 'تم التسليم',
};

/** Staff-only view of private donation delivery addresses and phone numbers (OE-03). */
export function DonationDeliveriesQueue({ items }: { items: readonly AdminDonationDeliveryItem[] }) {
  return (
    <Card id="queue-donation-deliveries" aria-labelledby="queue-donation-deliveries-title" className="scroll-mt-32 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="queue-donation-deliveries-title" className="text-heading font-bold text-ink">
          توصيل التبرعات الخاصة (<bdi dir="ltr" className="tabular-nums">{items.length}</bdi>)
        </h2>
        <Badge tone="donation">خاص بفريق التوصيل</Badge>
      </div>
      {items.length === 0 ? (
        <p className="text-caption text-ink-muted">لا توجد طلبات توصيل تبرعات حالياً.</p>
      ) : (
        <ul className="list-none divide-y divide-line p-0">
          {items.map((item) => (
            <li key={item.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0 text-caption text-ink">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-subhead font-semibold text-ink">{item.listingTitleAr}</p>
                <Badge tone={item.status === 'completed' ? 'brand' : 'donation'}>
                  {STATUS_LABELS[item.status] ?? item.status}
                </Badge>
              </div>
              <p className="text-ink-muted">
                المستلم: <bdi>{item.requesterAlias}</bdi> · المتبرع: <bdi>{item.donorAlias}</bdi>
                {item.reservedAt && <> · حُجز {formatPalestineDateTime(item.reservedAt)}</>}
              </p>
              <p>
                العنوان (سري): <bdi>{item.deliveryArea ?? '-'}</bdi>
                {item.deliveryLandmark && <> — <bdi>{item.deliveryLandmark}</bdi></>}
              </p>
              {item.deliveryPhone && (
                <p>
                  هاتف المستلم:{' '}
                  <a href={`tel:${item.deliveryPhone}`} className="font-semibold underline">
                    <bdi dir="ltr" className="tabular-nums">{item.deliveryPhone}</bdi>
                  </a>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
