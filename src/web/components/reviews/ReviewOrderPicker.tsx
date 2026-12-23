import { Star } from 'lucide-react';
import { Link } from 'react-router-dom';
import { InlineError } from '@web/components/InlineMessages';
import type { ReviewsPageState } from '@web/components/reviews/use-reviews-page';
import { Badge, buttonClass, EmptyState, Money } from '@web/components/ui';
import { formatPalestineDateTime } from '@web/lib/formatters';
import type { MyReviewOrderDto } from '@web/lib/review-api';

function reviewStatusText(order: MyReviewOrderDto) {
  if (order.myReview) return 'تم إرسال تقييمك';
  return order.windowOpen ? 'متاح للتقييم الآن' : 'انتهت مهلة التقييم';
}

function OrderCard({ order: ord, selected, onSelect }: { order: MyReviewOrderDto; selected: boolean; onSelect: () => void }) {
  const isBuyer = ord.roleInOrder === 'buyer';
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full rounded-tile p-3.5 text-start transition-[background-color,box-shadow] duration-150 ${
        selected ? 'bg-surface shadow-segment ring-2 ring-ink' : 'bg-sunken hover:bg-line/50'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-subhead font-bold text-ink">{ord.itemsSummaryAr}</span>
        <Badge tone="brand">{isBuyer ? 'مشتري' : 'بائع'}</Badge>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-muted">
        <span>{isBuyer ? `البائع: ${ord.sellerDisplayName}` : `المشتري: ${ord.buyerAlias}`}</span>
        <span>
          القيمة: <Money agorot={ord.subtotalAgorot} />
        </span>
        <span>التسليم: {formatPalestineDateTime(ord.handedOverAt)}</span>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Badge tone={ord.revealState.isRevealed ? 'brand' : 'neutral'}>
          {ord.revealState.isRevealed ? 'تم الكشف' : 'بانتظار الكشف'}
        </Badge>
        <span className="text-caption text-ink-muted">{reviewStatusText(ord)}</span>
      </div>
    </button>
  );
}

/** The completed orders the user can review; one is always open (the first, until another is picked). */
export function ReviewOrderPicker({ page }: { page: ReviewsPageState }) {
  const { myOrders, orders } = page;
  if (myOrders.isLoading) {
    return (
      <p role="status" className="m-0 text-body text-ink-muted">
        جارٍ تحميل الطلبات المؤهلة للتقييم...
      </p>
    );
  }
  if (myOrders.isError) return <InlineError>{(myOrders.error as Error).message}</InlineError>;
  if (orders.length === 0) {
    return (
      <EmptyState
        icon={Star}
        title="لا توجد طلبات مكتملة مؤهلة للتقييم حالياً"
        headingLevel={3}
        action={
          <Link to="/cart" className={buttonClass({ variant: 'secondary' })}>
            عرض الطلبات
          </Link>
        }
      />
    );
  }
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {orders.map((ord) => (
        <OrderCard
          key={ord.orderId}
          order={ord}
          selected={page.activeOrder?.orderId === ord.orderId}
          onSelect={() => page.selectOrder(ord.orderId)}
        />
      ))}
    </div>
  );
}
