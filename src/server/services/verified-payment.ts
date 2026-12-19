import type { CashCollectionProvider } from '../adapters/cash-collection';
import { executeIdempotentFinancialOp } from './financial-ops';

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
