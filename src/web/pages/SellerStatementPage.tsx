import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Lock, Receipt, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Money } from '@web/components/Badges';
import { fetchMe, fetchSellerStatement, updatePayoutMethod } from '@web/lib/api';
import {
  LEDGER_ENTRY_LABELS_AR,
  SETTLEMENT_STATUS_LABELS_AR,
  labelOrFallback,
} from '@web/lib/formatters';

export function SellerStatementPage() {
  const qc = useQueryClient();
  const { data: meData } = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const user = meData?.user ?? null;

  const { data, isLoading } = useQuery({
    queryKey: ['seller-statement', user?.id ?? null],
    queryFn: fetchSellerStatement,
    enabled: Boolean(user?.phoneVerified),
  });

  const [selectedMethod, setSelectedMethod] = useState<'cash_shop' | 'bank_transfer' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const methodMutation = useMutation({
    mutationFn: (method: 'cash_shop' | 'bank_transfer') =>
      updatePayoutMethod({ payoutMethod: method }),
    onSuccess: () => {
      setNotice('تم تحديث طريقة استلام الدفعات الأسبوعية القادمة.');
      qc.invalidateQueries({ queryKey: ['seller-statement'] });
    },
  });

  if (!user?.phoneVerified) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#295b42]/30 bg-[#eaf3ee] p-6 space-y-3">
        <div className="flex items-center gap-2 font-bold text-[#295b42]">
          <Lock className="h-5 w-5" aria-hidden="true" />
          <span>كشف حساب البائع</span>
        </div>
        <p className="m-0 text-sm text-[#1b211d]">يرجى توثيق رقم الهاتف لعرض كشف الأرباح والدفعات الأسبوعية.</p>
        <Link to="/auth" className="inline-block rounded-xl bg-[#295b42] px-4 py-2 text-sm font-semibold text-white no-underline">
          دخول وتوثيق الهاتف
        </Link>
      </div>
    );
  }

  if (isLoading || !data) {
    return <p className="text-sm text-[#4c5750]">جاري تحميل كشف الحساب...</p>;
  }

  const { summary, nextPayout, payouts, entries } = data;
  const activeMethod = selectedMethod ?? data.payoutMethod;
  const disclosedBankFeeAgorot = data.disclosedBankTransferFeeAgorot ?? (data.bankTransferFeeAgorot || 500);
  const totalHeldAgorot = summary.pendingEligibilityAgorot + summary.disputedHeldAgorot;
  const totalFeesAndDeductions =
    summary.commissionNetAgorot + summary.inspectionDeductionsAgorot + summary.inboundDeductionsAgorot;
  const recoverableFromSeller = summary.recoverableFromSellerAgorot ?? Math.max(0, -summary.rawEligibleNetAgorot);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Wallet className="h-6 w-6 text-[#295b42]" aria-hidden="true" />
          <h1 className="m-0 text-2xl font-bold text-[#1b211d]">كشف حساب الأرباح والدفعات</h1>
        </div>
        <span className="rounded-full border border-[#e4dfd4] bg-[#ffffff] px-3 py-1 text-xs text-[#4c5750]">
          مطابقة محاسبية: <Money agorot={summary.reconciliationDiffAgorot} />
        </span>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#295b42]/30 bg-[#eaf3ee] p-3 text-xs text-[#295b42]">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {recoverableFromSeller > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-[#b4532e]/40 bg-[#fceee8] p-3.5 text-xs text-(--accent-terracotta)">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            يوجد رصيد تسوية سالب مستحق الاسترداد قدره <Money agorot={recoverableFromSeller} alwaysDecimals />{' '}
            (بسبب استرداد أو رسوم بعد صرف دفعة سابقة) وسيُخصم من الأرباح القادمة أو يُسوّى حسب الاتفاق.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-1">
          <div className="text-xs text-[#4c5750]">الرصيد المعلّق</div>
          <div className="text-2xl font-bold text-(--accent-terracotta)">
            <Money agorot={totalHeldAgorot} alwaysDecimals />
          </div>
          <div className="text-[11px] text-[#4c5750]">
            يشمل المبيعات ضمن مهلة الإرجاع وأي مبالغ متنازع عليها ({<Money agorot={summary.disputedHeldAgorot} alwaysDecimals />})
          </div>
        </div>

        <div className="rounded-2xl border border-[#295b42]/35 bg-[#eaf3ee] p-4 space-y-1">
          <div className="text-xs font-medium text-[#295b42]">المبلغ المستحق</div>
          <div className="text-2xl font-bold text-[#1b211d]">
            <Money agorot={summary.eligiblePayableAgorot} alwaysDecimals />
          </div>
          <div className="text-[11px] text-[#295b42]">جاهز للتسوية الأسبوعية بعد خصم العمولات والرسوم</div>
        </div>

        <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-1">
          <div className="text-xs text-[#4c5750]">الدفعة القادمة</div>
          <div className="text-2xl font-bold text-[#1b211d]">
            <Money agorot={nextPayout ? nextPayout.netDisbursedAgorot : summary.eligiblePayableAgorot} alwaysDecimals />
          </div>
          <div className="text-[11px] text-[#4c5750]">
            {nextPayout ? `تسوية جاهزة للصرف (${nextPayout.payoutMethod === 'cash_shop' ? 'نقداً بالمحل' : 'تحويل بنكي'})` : 'تُجمع تلقائياً عند تشغيل التسوية الأسبوعية'}
          </div>
        </div>

        <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-1">
          <div className="text-xs text-[#4c5750]">إجمالي المبيعات</div>
          <div className="text-xl font-bold text-[#1b211d]">
            <Money agorot={summary.grossRecordedAgorot} alwaysDecimals />
          </div>
          <div className="text-[11px] text-[#4c5750]">
            المُستردات: <Money agorot={summary.refundedAgorot} alwaysDecimals />
          </div>
        </div>

        <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-1">
          <div className="text-xs text-[#4c5750]">العمولات والرسوم</div>
          <div className="text-xl font-bold text-[#1b211d]">
            <Money agorot={totalFeesAndDeductions} alwaysDecimals />
          </div>
          <div className="text-[11px] text-[#4c5750]">
            عمولة صافية: <Money agorot={summary.commissionNetAgorot} alwaysDecimals /> • فحص: <Money agorot={summary.inspectionDeductionsAgorot} alwaysDecimals />
          </div>
        </div>

        <div className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-4 space-y-2">
          <div className="text-xs text-[#4c5750]">طريقة الصرف المفضلة</div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedMethod('cash_shop');
                methodMutation.mutate('cash_shop');
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                activeMethod === 'cash_shop'
                  ? 'bg-[#295b42] text-white'
                  : 'border border-[#c9c1b0] bg-[#faf8f4] text-[#1b211d]'
              }`}
            >
              نقداً بالمحل (₪0 رسوم)
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedMethod('bank_transfer');
                methodMutation.mutate('bank_transfer');
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                activeMethod === 'bank_transfer'
                  ? 'bg-[#1b211d] text-white'
                  : 'border border-[#c9c1b0] bg-[#faf8f4] text-[#1b211d]'
              }`}
            >
              تحويل بنكي (رسوم فعلية <Money agorot={disclosedBankFeeAgorot} />)
            </button>
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Receipt className="h-5 w-5 text-[#295b42]" aria-hidden="true" />
          <h2 className="m-0 text-base font-bold text-[#1b211d]">سجل الدفعات ({payouts.length})</h2>
        </div>
        {payouts.length === 0 ? (
          <p className="m-0 text-xs text-[#4c5750]">لا توجد تسويات أسبوعية مسجلة حتى الآن.</p>
        ) : (
          <div className="space-y-2">
            {payouts.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e4dfd4] bg-[#faf8f4] p-3 text-xs"
              >
                <div>
                  <span className="font-bold text-[#1b211d]">
                    صافي الصرف: <Money agorot={p.netDisbursedAgorot} alwaysDecimals />
                  </span>{' '}
                  <span className="text-[#4c5750]">
                    ({p.payoutMethod === 'cash_shop' ? 'استلام نقدي' : `تحويل بنكي، عمولة تحويل ₪${p.transferFeeAgorot / 100}`})
                  </span>
                </div>
                <div className="text-[#4c5750]">
                  {p.status === 'paid'
                    ? `مدفوعة • إيصال: ${p.payoutReceiptRef ?? '-'}`
                    : p.status === 'invalidated'
                      ? `${labelOrFallback(SETTLEMENT_STATUS_LABELS_AR, p.status)}${p.invalidationReason ? ` (${p.invalidationReason})` : ''}`
                      : labelOrFallback(SETTLEMENT_STATUS_LABELS_AR, p.status)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#e4dfd4] bg-[#ffffff] p-5 space-y-3">
        <h2 className="m-0 text-base font-bold text-[#1b211d]">قيود دفتر الحساب التفصيلية ({entries.length})</h2>
        {entries.length === 0 ? (
          <p className="m-0 text-xs text-[#4c5750]">لا توجد حركات مالية مسجلة بعد.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#e4dfd4] text-start text-[#4c5750]">
                  <th className="py-2 text-start font-medium">البيان</th>
                  <th className="py-2 text-start font-medium">النوع</th>
                  <th className="py-2 text-start font-medium">المبلغ</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="border-b border-[#e4dfd4]/60">
                    <td className="py-2 text-[#1b211d]">{e.descriptionAr}</td>
                    <td className="py-2 text-[#4c5750]">
                      {labelOrFallback(LEDGER_ENTRY_LABELS_AR, e.entryType)}
                    </td>
                    <td className={`py-2 font-bold ${e.amountAgorot < 0 ? 'text-(--accent-terracotta)' : 'text-[#295b42]'}`}>
                      <Money agorot={e.amountAgorot} alwaysDecimals />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
