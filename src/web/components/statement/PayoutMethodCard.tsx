import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ErrorBanner, NoticeBanner } from '@web/components/admin/Banners';
import { ShopInfo } from '@web/components/shop/ShopInfo';
import { Button, Card, Field, Input, Money, Segmented } from '@web/components/ui';
import { updatePayoutMethod, type SellerStatementResponse } from '@web/lib/api';
import { queryKeys } from '@web/lib/query-keys';
import { useShop } from '@web/lib/shop-api';

type PayoutMethod = 'cash_shop' | 'bank_transfer';

/** Cash at the shop or a bank transfer (with its fee). Cash-only pilots show the method without a choice. */
export function PayoutMethodCard({ data, cashOnly, userId }: { data: SellerStatementResponse; cashOnly: boolean; userId: string | null }) {
  const qc = useQueryClient();
  const { shop } = useShop();
  const [selected, setSelected] = useState<PayoutMethod | null>(null);
  const [bankName, setBankName] = useState(data.bankName ?? '');
  const [bankIban, setBankIban] = useState(data.bankIban ?? '');
  const [bankHolderName, setBankHolderName] = useState(data.bankHolderName ?? '');
  const [notice, setNotice] = useState<string | null>(null);
  const activeMethod: PayoutMethod = cashOnly ? 'cash_shop' : (selected ?? data.payoutMethod);
  const method = useMutation({
    mutationFn: (payload: Parameters<typeof updatePayoutMethod>[0]) => updatePayoutMethod(payload),
    onMutate: (payload) => {
      setSelected(payload.payoutMethod);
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
  const canSaveBank = bankName.trim().length >= 2 && bankIban.trim().length >= 10 && bankHolderName.trim().length >= 2;

  const saveBank = (e: FormEvent) => {
    e.preventDefault();
    if (!canSaveBank) return;
    method.mutate({
      payoutMethod: 'bank_transfer',
      bankName: bankName.trim(),
      bankIban: bankIban.trim(),
      bankHolderName: bankHolderName.trim(),
    });
  };

  return (
    <Card aria-labelledby="payout-method-title" className="space-y-3">
      <h2 id="payout-method-title" className="text-heading font-semibold text-ink">طريقة استلام الدفعات</h2>
      {cashOnly ? (
        <p className="text-body text-ink">نقداً من المحل بدون رسوم.</p>
      ) : (
        <Segmented<PayoutMethod>
          label="طريقة استلام الدفعات"
          value={activeMethod}
          onChange={(next) => {
            if (next === 'cash_shop') {
              method.mutate({ payoutMethod: 'cash_shop' });
            } else {
              setSelected('bank_transfer');
              setNotice(null);
            }
          }}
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
      {activeMethod === 'cash_shop' && shop && (
        <div className="space-y-2 rounded-tile bg-sunken p-3.5">
          <p className="text-caption font-semibold text-ink">عنوان ومواعيد استلام الدفعات النقدية:</p>
          <ShopInfo shop={shop} />
        </div>
      )}
      {!cashOnly && activeMethod === 'bank_transfer' && (
        <form onSubmit={saveBank} className="grid grid-cols-1 gap-3 rounded-tile bg-sunken p-3.5 sm:grid-cols-2">
          <Field label="اسم البنك">
            {(control) => <Input {...control} value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="مثال: بنك فلسطين" />}
          </Field>
          <Field label="اسم صاحب الحساب">
            {(control) => <Input {...control} value={bankHolderName} onChange={(e) => setBankHolderName(e.target.value)} />}
          </Field>
          <Field label="رقم الحساب / IBAN" className="sm:col-span-2">
            {(control) => <Input {...control} dir="ltr" value={bankIban} onChange={(e) => setBankIban(e.target.value)} placeholder="PS..." />}
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" disabled={method.isPending || !canSaveBank} fullWidthOnMobile>
              حفظ بيانات التحويل البنكي
            </Button>
          </div>
        </form>
      )}
      {notice && <NoticeBanner>{notice}</NoticeBanner>}
      <ErrorBanner message={method.error?.message} />
    </Card>
  );
}
