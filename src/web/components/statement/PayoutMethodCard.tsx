import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { Card, Money, Segmented } from '@web/components/ui';
import { updatePayoutMethod, type SellerStatementResponse } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';

type PayoutMethod = 'cash_shop' | 'bank_transfer';

/** Cash at the shop or a bank transfer (with its fee). Cash-only pilots show the method without a choice. */
export function PayoutMethodCard({ data, cashOnly, userId }: { data: SellerStatementResponse; cashOnly: boolean; userId: string | null }) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<PayoutMethod | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const method = useMutation({
    mutationFn: (next: PayoutMethod) => updatePayoutMethod({ payoutMethod: next }),
    onMutate: (next) => {
      setSelected(next);
      setNotice(null);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.sellerStatement(userId) });
      setSelected(null);
      setNotice('تم تحديث طريقة استلام الدفعات القادمة.');
    },
    onError: () => setSelected(null),
  });
  const bankFeeAgorot = data.disclosedBankTransferFeeAgorot ?? (data.bankTransferFeeAgorot || 500);

  return (
    <Card aria-labelledby="payout-method-title" className="space-y-3">
      <h2 id="payout-method-title" className="m-0 text-heading font-semibold text-ink">طريقة استلام الدفعات</h2>
      {cashOnly ? (
        <p className="m-0 text-body text-ink">نقداً من المحل بدون رسوم.</p>
      ) : (
        <Segmented<PayoutMethod>
          label="طريقة استلام الدفعات"
          value={selected ?? data.payoutMethod}
          onChange={(next) => method.mutate(next)}
          options={[
            { value: 'cash_shop', label: 'نقداً من المحل', disabled: method.isPending },
            {
              value: 'bank_transfer',
              label: <>تحويل بنكي (رسوم <Money agorot={bankFeeAgorot} />)</>,
              disabled: method.isPending,
            },
          ]}
        />
      )}
      {notice && <NoticeBanner>{notice}</NoticeBanner>}
      <ErrorBanner message={method.error?.message} />
    </Card>
  );
}
