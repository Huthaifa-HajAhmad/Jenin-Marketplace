import { StaffReceipts, type CashCollectionProvider } from '../adapters/cash-collection';
import { executeIdempotentFinancialOp } from './financial-ops';
import { canonicalReceiptKey, isValidStaffReceiptRef, normalizeReceiptRef } from './receipt-ref';

// Only the reconciliation service constructs this after checking the administrator's evidence.
export class VerifiedPayment implements CashCollectionProvider {
  constructor(
    readonly operationId: string,
    readonly amount: number,
    readonly receiptRef: string,
    readonly check: () => boolean,
    readonly finalize: (result: object) => void,
  ) {}

  async recordCollection(): Promise<never> { throw new Error('Payment already verified'); }
  recordBuyerRefund = this.recordCollection;
  recordSellerPayout = this.recordCollection;
}

export function executorFor(provider: CashCollectionProvider): typeof executeIdempotentFinancialOp {
  if (provider instanceof StaffReceipts) {
    return async params => {
      const normalized = params.manualReceipt ? normalizeReceiptRef(params.manualReceipt) : '';
      if (!isValidStaffReceiptRef(normalized)) {
        return { ok: false as const, status: 400 as const, error: 'أدخل رقم الإيصال بعد التحقق من العملية.' };
      }
      if (provider.cashOnly && normalized.startsWith('bank:')) {
        return {
          ok: false as const,
          status: 409 as const,
          error: 'الدفع الإلكتروني غير متاح حالياً؛ سجّل إيصالاً نقدياً (\u2066cash:\u2069) فقط.',
        };
      }
      return executeIdempotentFinancialOp({
        ...params,
        manualReceipt: normalized,
        idempotencyKey: params.idempotencyKey || 'staff-receipt:' + canonicalReceiptKey(normalized),
      });
    };
  }
  if (!(provider instanceof VerifiedPayment)) return executeIdempotentFinancialOp;
  return async params => {
    return params.sqlite.transaction(() => {
      if (!provider.check()) {
        return { ok: false as const, status: 409 as const, error: 'تغيّرت العملية أو استُخدم الإيصال.' };
      }
      const prepared = params.prepareTx();
      if (!prepared.ok) return prepared;
      if (prepared.data.amountAgorot !== provider.amount) {
        return { ok: false as const, status: 409 as const, error: 'تغيّر المبلغ المستحق.' };
      }
      const result = params.commitTx({
        operationId: provider.operationId, prepared: prepared.data,
        external: { receiptRef: provider.receiptRef } as Awaited<ReturnType<typeof params.runExternal>>,
      });
      if (result.ok) provider.finalize(result);
      return result;
    }).immediate();
  };
}
