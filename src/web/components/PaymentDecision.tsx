import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { parseShekelsToAgorot } from '@shared/arabic/normalize';

async function submitReview(id: string, body: object) {
  const response = await fetch('/api/admin/payment-review/' + encodeURIComponent(id), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error((await response.json()).error);
}

export function PaymentDecision({ id }: { id: string }) {
  const [outcome, setOutcome] = useState('unknown');
  const client = useQueryClient();
  const decision = useMutation({
    mutationFn: (body: object) => submitReview(id, body),
    onSuccess: () => client.invalidateQueries(),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const base = { outcome, evidence: data.get('evidence'), reason: data.get('reason') };
    decision.mutate(outcome === 'paid' ? {
      ...base, receipt: data.get('receipt'), amountAgorot: parseShekelsToAgorot(String(data.get('amount'))),
    } : base);
  }
  return (
    <form onSubmit={submit} onChange={() => decision.reset()}>
      <fieldset className="mt-3 grid gap-3 sm:grid-cols-2 [&_input]:w-full [&_input]:rounded [&_input]:border [&_input]:p-2"
        disabled={decision.isPending}>
        <label>نتيجة التحقق
          <select className="w-full rounded border p-2" value={outcome} onChange={e => setOutcome(e.target.value)}>
            <option value="unknown">غير محسومة — إبقاء التعليق</option>
            <option value="paid">تأكد الدفع — تسجيله دون دفع جديد</option>
            <option value="unpaid">تأكد عدم الدفع — السماح بمحاولة جديدة</option>
          </select>
        </label>
        <label>مرجع الدليل<input name="evidence" required minLength={3} maxLength={160} /></label>
        <label>سبب القرار<input name="reason" required minLength={3} maxLength={400} /></label>
        {outcome === 'paid' && <>
          <label>رقم الإيصال<input name="receipt" required maxLength={80} /></label>
          <label>المبلغ بالشيكل<input name="amount" inputMode="decimal" required /></label>
        </>}
        {outcome !== 'unknown' && <label key={outcome}>
          <input type="checkbox" className="!w-auto" required /> تحققت من الدليل وأؤكد القرار النهائي
        </label>}
        <button className="rounded-lg bg-[#295b42] p-2 text-white">تسجيل نتيجة التحقق</button>
      </fieldset>
      {decision.error && <p role="alert">{decision.error.message}</p>}
      {decision.isSuccess && outcome === 'unknown' && <p role="status">تم حفظ الملاحظة وبقيت العملية معلّقة.</p>}
    </form>
  );
}
