import { PaymentHistory } from './PaymentHistory';
import { PaymentDecision } from './PaymentDecision';
import { useQuery } from '@tanstack/react-query';
import { Money } from './Badges';
import { formatPalestineDateTime } from '@web/lib/formatters';

const labels = {
  order_collection: 'تحصيل طلب', buyer_refund: 'استرداد للمشتري',
  inspection_fee_collection: 'رسوم فحص', seller_payout: 'دفعة بائع',
};

interface Payment {
  id: string;
  operationType: keyof typeof labels;
  entityId: string;
  status: 'pending' | 'failed';
  receipt: string | null;
  createdAt: string;
  amountAgorot: number;
  replacements: string[];
  reviewable: number;
}

export function PaymentReview({ userId, canDecide }: { userId: string; canDecide: boolean }) {
  const queue = useQuery({
    queryKey: ['payment-review', userId],
    queryFn: async (): Promise<{ items: Payment[] }> => {
      const res = await fetch('/api/admin/payment-review');
      if (!res.ok) throw new Error('تعذر تحميل الدفعات');
      return res.json();
    },
  });
  return (
    <section id="payment-review" className="scroll-mt-20 space-y-3 rounded-2xl border bg-white p-5">
      <div className="flex justify-between gap-2">
        <h2 className="font-bold">دفعات تحتاج إلى مراجعة</h2>
        <button onClick={() => queue.refetch()} disabled={queue.isFetching}>تحديث</button>
      </div>
      {queue.error && <p role="alert">{queue.error.message}</p>}
      {queue.data?.items.length === 0 && <p>لا توجد دفعات معلّقة.</p>}
      {queue.data?.items.map(item => (
        <article key={item.id} className="space-y-1 rounded-xl bg-[#faf8f4] p-3 text-sm [overflow-wrap:anywhere]">
          <strong>{labels[item.operationType]} · <Money agorot={item.amountAgorot} /></strong>
          <p>{item.status === 'failed' ? 'فشل التسجيل' : 'قيد التحقق'} · {formatPalestineDateTime(item.createdAt)}</p>
          <p>السجل <bdi>{item.entityId}</bdi></p>
          <p>الإيصال <bdi>{item.receipt ?? 'غير متوفر'}</bdi></p>
          {item.replacements.map(id => <p key={id}>تسوية بديلة <bdi>{id}</bdi></p>)}
          {canDecide && (item.reviewable
            ? <PaymentDecision id={item.id} />
            : <p>العملية قيد التنفيذ. لا تسجّل دفعة جديدة.</p>)}
        </article>
      ))}
      {canDecide && <PaymentHistory userId={userId} />}
    </section>
  );
}
