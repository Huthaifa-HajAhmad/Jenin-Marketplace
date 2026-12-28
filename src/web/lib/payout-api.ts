import { apiFetch } from '@web/lib/http';

export interface SellerStatementResponse {
  payoutMethod: 'cash_shop' | 'bank_transfer';
  bankTransferFeeAgorot: number;
  disclosedBankTransferFeeAgorot?: number;
  bankName?: string | null;
  bankIban?: string | null;
  bankHolderName?: string | null;
  summary: {
    cutoffIso: string;
    grossRecordedAgorot: number;
    refundedAgorot: number;
    pendingEligibilityAgorot: number;
    disputedHeldAgorot: number;
    eligibleSalesGrossAgorot: number;
    commissionNetAgorot: number;
    inspectionDeductionsAgorot: number;
    inboundDeductionsAgorot: number;
    alreadyPaidOutAgorot: number;
    rawEligibleNetAgorot: number;
    eligiblePayableAgorot: number;
    recoverableFromSellerAgorot?: number;
    reconciliationDiffAgorot: number;
  };
  nextPayout: {
    id: string;
    netDisbursedAgorot: number;
    payableAgorot: number;
    transferFeeAgorot: number;
    payoutMethod: string;
    status: string;
    createdAt: string;
  } | null;
  payouts: Array<{
    id: string;
    payoutMethod: 'cash_shop' | 'bank_transfer';
    payableAgorot: number;
    transferFeeAgorot: number;
    netDisbursedAgorot: number;
    status: 'ready' | 'paid' | 'invalidated';
    invalidationReason?: string | null;
    payoutReceiptRef: string | null;
    paidAt: string | null;
    createdAt: string;
  }>;
  entries: Array<{
    id: string;
    orderId: string | null;
    entryType: string;
    amountAgorot: number;
    eligibleAt: string;
    descriptionAr: string;
    createdAt: string;
  }>;
}

export function fetchSellerStatement() {
  return apiFetch<SellerStatementResponse>('/api/seller/statement');
}

export function updatePayoutMethod(payload: {
  payoutMethod: 'cash_shop' | 'bank_transfer';
  bankTransferFeeAgorot?: number;
  bankName?: string | null;
  bankIban?: string | null;
  bankHolderName?: string | null;
}) {
  return apiFetch<{
    payoutMethod: string;
    bankTransferFeeAgorot: number;
    disclosedBankTransferFeeAgorot: number;
    bankName?: string | null;
    bankIban?: string | null;
    bankHolderName?: string | null;
  }>('/api/seller/payout-method', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
