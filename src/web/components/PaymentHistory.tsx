import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Money } from './Badges';
import { formatPalestineDateTime } from '@web/lib/formatters';

const outcomes = { paid: 'تم الدفع', unpaid: 'لم يتم الدفع', unknown: 'غير محسومة' };
interface Review {
  id: string;
  entityId: string;
  operationId: string;
  actorId: string;
  evidence: string;
  reason: string;
  outcome: keyof typeof outcomes;
  amountAgorot: number;
  receipt: string | null;
  createdAt: string;
}

export function PaymentHistory({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const audit = useQuery({
    queryKey: ['payment-history', userId],
    enabled: open,
    queryFn: async (): Promise<{ items: Review[] }> => {
      const response = await fetch('/api/admin/payment-review/history');
      if (!response.ok) throw new Error('تعذر تحميل سجل المراجعة');
      return response.json();
    },
  });
  return (
    <details onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">سجل التحقق — آخر ١٠٠ قرار</summary>
      {audit.error && <p role="alert">{audit.error.message}</p>}
      {audit.data?.items.length === 0 && <p>لا توجد قرارات.</p>}
      {audit.data?.items.map(row => (
        <article className="border-t py-3 text-sm [overflow-wrap:anywhere]" key={row.id}>
          <strong>{outcomes[row.outcome]} · <Money agorot={row.amountAgorot} /></strong>
          <p>{formatPalestineDateTime(row.createdAt)} · المدير <bdi>{row.actorId}</bdi></p>
          <p>السجل <bdi>{row.entityId}</bdi> · العملية <bdi>{row.operationId}</bdi></p>
          <p>الدليل <bdi>{row.evidence}</bdi> · الإيصال <bdi>{row.receipt ?? 'غير متوفر'}</bdi></p>
          <p>{row.reason}</p>
        </article>
      ))}
    </details>
  );
}
