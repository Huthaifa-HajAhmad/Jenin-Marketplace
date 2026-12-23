import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { ErrorBanner } from '@web/components/admin/Banners';
import { PaymentDecision } from '@web/components/PaymentDecision';
import { PaymentHistory } from '@web/components/PaymentHistory';
import { Badge, Button, Card, Money } from '@web/components/ui';
import { formatPalestineDateTime } from '@web/lib/formatters';
import { apiFetch } from '@web/lib/http';
import { queryKeys } from '@web/lib/query-keys';

const OPERATION_LABELS = {
  order_collection: 'تحصيل طلب',
  buyer_refund: 'استرداد للمشتري',
  inspection_fee_collection: 'رسوم فحص',
  seller_payout: 'دفعة بائع',
} as const;

interface Payment {
  id: string;
  operationType: keyof typeof OPERATION_LABELS;
  entityId: string;
  status: 'pending' | 'failed';
  receipt: string | null;
  createdAt: string;
  amountAgorot: number;
  replacements: string[];
  reviewable: number;
}

function PaymentItem({ item, canDecide }: { item: Payment; canDecide: boolean }) {
  return (
    <article className="space-y-3 rounded-tile bg-sunken p-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="m-0 text-subhead font-semibold text-ink">{OPERATION_LABELS[item.operationType]}</h3>
          <Badge tone={item.status === 'failed' ? 'danger' : 'accent'}>
            {item.status === 'failed' ? 'فشل التسجيل' : 'قيد التحقق'}
          </Badge>
        </div>
        <span className="text-subhead font-semibold text-ink">
          <Money agorot={item.amountAgorot} />
        </span>
      </div>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-caption">
        <dt className="text-ink-muted">التاريخ</dt>
        <dd className="m-0 text-ink">{formatPalestineDateTime(item.createdAt)}</dd>
        <dt className="text-ink-muted">السجل</dt>
        <dd className="m-0 text-ink"><bdi dir="ltr">{item.entityId}</bdi></dd>
        <dt className="text-ink-muted">الإيصال</dt>
        <dd className="m-0 text-ink"><bdi dir="ltr">{item.receipt ?? 'غير متوفر'}</bdi></dd>
        {item.replacements.map((id) => (
          <div key={id} className="contents">
            <dt className="text-ink-muted">تسوية بديلة</dt>
            <dd className="m-0 text-ink"><bdi dir="ltr">{id}</bdi></dd>
          </div>
        ))}
      </dl>
      {canDecide &&
        (item.reviewable ? (
          <PaymentDecision id={item.id} />
        ) : (
          <p className="m-0 text-caption font-medium text-accent">العملية قيد التنفيذ. لا تسجّل دفعة جديدة.</p>
        ))}
    </article>
  );
}

export function PaymentReview({ userId, canDecide }: { userId: string; canDecide: boolean }) {
  const queue = useQuery({
    queryKey: [...queryKeys.paymentReview(), userId],
    queryFn: () => apiFetch<{ items: Payment[] }>('/api/admin/payment-review'),
  });

  return (
    <Card id="payment-review" aria-labelledby="payment-review-title" className="scroll-mt-28 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="payment-review-title" className="m-0 text-heading font-semibold text-ink">
          دفعات تحتاج إلى مراجعة
        </h2>
        <Button variant="ghost" size="sm" onClick={() => queue.refetch()} disabled={queue.isFetching}>
          <RefreshCw className={`size-4 ${queue.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
          تحديث
        </Button>
      </div>
      <ErrorBanner message={queue.error?.message} />
      {queue.data?.items.length === 0 && <p className="m-0 text-caption text-ink-muted">لا توجد دفعات معلّقة.</p>}
      <div className="space-y-3">
        {queue.data?.items.map((item) => (
          <PaymentItem key={item.id} item={item} canDecide={canDecide} />
        ))}
      </div>
      {canDecide && <PaymentHistory userId={userId} />}
    </Card>
  );
}
