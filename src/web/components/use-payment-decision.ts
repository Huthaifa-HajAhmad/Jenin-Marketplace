import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { parseShekelsToAgorot } from '@web/lib/formatters';
import { apiFetch } from '@web/lib/http';
import { invalidateAfterAdminMutation, invalidateAfterOrderMutation } from '@web/lib/query-keys';

export type Outcome = 'unknown' | 'paid' | 'unpaid';

/**
 * Staff decision on a payment under review. "Paid" also needs the receipt and the
 * amount in shekels; the other outcomes send only the evidence and the reason.
 */
export function usePaymentDecision(id: string) {
  const [outcome, setOutcome] = useState<Outcome>('unknown');
  const [amountError, setAmountError] = useState<string | null>(null);
  const client = useQueryClient();
  const decision = useMutation({
    mutationFn: (body: object) =>
      apiFetch<unknown>(`/api/admin/payment-review/${encodeURIComponent(id)}`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => Promise.all([invalidateAfterAdminMutation(client), invalidateAfterOrderMutation(client)]),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const base = { outcome, evidence: data.get('evidence'), reason: data.get('reason') };
    if (outcome !== 'paid') {
      decision.mutate(base);
      return;
    }
    const amountAgorot = parseShekelsToAgorot(String(data.get('amount')));
    if (amountAgorot === null) {
      setAmountError('اكتب المبلغ بالأرقام، مثل 95.50');
      return;
    }
    decision.mutate({ ...base, receipt: data.get('receipt'), amountAgorot });
  }

  /** Any edit to the form clears the last result and the amount error. */
  function resetFeedback() {
    decision.reset();
    setAmountError(null);
  }

  return { outcome, setOutcome, amountError, decision, submit, resetFeedback };
}
