import crypto from 'node:crypto';
import type { PayoutMethod } from '../../domain/settlement/ledger';

export interface CashReceiptResult {
  receiptRef: string;
}

export interface CashCollectionProvider {
  recordCollection(params: {
    orderId: string;
    custodian: 'shop' | 'courier';
    expectedAgorot: number;
    actualCollectedAgorot: number;
  }): Promise<CashReceiptResult>;
  recordSellerPayout(params: {
    settlementId: string;
    method: PayoutMethod;
    netDisbursedAgorot: number;
  }): Promise<CashReceiptResult>;
  recordBuyerRefund(params: {
    orderId: string;
    refundedAgorot: number;
  }): Promise<CashReceiptResult>;
}

export class StaffReceipts implements CashCollectionProvider {
  constructor(readonly cashOnly = false) {}
  async recordCollection(): Promise<never> { throw new Error('Staff receipt required'); }
  recordBuyerRefund = this.recordCollection;
  recordSellerPayout = this.recordCollection;
}

export class SimulatedCashCollectionAdapter implements CashCollectionProvider {
  async recordCollection(params: {
    orderId: string;
    custodian: 'shop' | 'courier';
  }): Promise<CashReceiptResult> {
    const prefix = params.custodian === 'shop' ? 'RCP-SHOP' : 'RCP-COD';
    return { receiptRef: `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}` };
  }

  async recordSellerPayout(params: {
    settlementId: string;
    method: PayoutMethod;
  }): Promise<CashReceiptResult> {
    const prefix = params.method === 'cash_shop' ? 'PAY-CASH' : 'PAY-BANK';
    return { receiptRef: `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}` };
  }

  async recordBuyerRefund(): Promise<CashReceiptResult> {
    return { receiptRef: `RFD-${crypto.randomUUID().slice(0, 8).toUpperCase()}` };
  }
}
