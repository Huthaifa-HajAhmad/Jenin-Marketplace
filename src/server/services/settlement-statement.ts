import { eq } from 'drizzle-orm';
import { type PayoutMethod } from '../../domain/settlement/ledger';
import { users } from '../db/schema';
import { invalidateUnpaidSettlementsForSeller } from './refund-service';

export { invalidateUnpaidSettlementsForSeller };

import { DEFAULT_BANK_TRANSFER_FEE_AGOROT, runIndependentSellerReconciliation, type SettlementServiceDeps } from './settlement-reconciliation';

export function getSellerStatementView(
  deps: Omit<SettlementServiceDeps, 'cashProvider'>,
  sellerId: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const seller = deps.db.select().from(users).where(eq(users.id, sellerId)).get();
  if (!seller) {
    return { ok: false as const, status: 404 as const, error: 'البائع غير موجود.' };
  }

  const disclosedBankTransferFeeAgorot =
    deps.defaultBankTransferFeeAgorot ?? DEFAULT_BANK_TRANSFER_FEE_AGOROT;

  const { summary, reconciliation, entries, settlements } = runIndependentSellerReconciliation(
    deps.db,
    sellerId,
    nowIso,
  );

  const sortedPayouts = [...settlements].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const nextPayout = sortedPayouts.find((p) => p.status === 'ready') ?? null;

  const publicEntries = entries.map((e) => ({
    id: e.id,
    orderId: e.orderId,
    inspectionId: e.inspectionId,
    entryType: e.entryType,
    amountAgorot: e.amountAgorot,
    eligibleAt: e.eligibleAt,
    descriptionAr: e.descriptionAr,
    createdAt: e.createdAt,
  }));

  return {
    ok: true as const,
    payoutMethod: seller.payoutMethod,
    bankTransferFeeAgorot:
      seller.payoutMethod === 'bank_transfer' ? disclosedBankTransferFeeAgorot : 0,
    disclosedBankTransferFeeAgorot,
    bankName: seller.bankName,
    bankIban: seller.bankIban,
    bankHolderName: seller.bankHolderName,
    summary,
    reconciliationIssues: reconciliation.issues,
    nextPayout,
    payouts: sortedPayouts,
    entries: publicEntries,
  };
}

export function updateSellerPayoutMethod(
  deps: Omit<SettlementServiceDeps, 'cashProvider'>,
  sellerId: string,
  params: {
    payoutMethod: PayoutMethod;
    bankName?: string | null;
    bankIban?: string | null;
    bankHolderName?: string | null;
  },
) {
  const disclosedBankFee = deps.defaultBankTransferFeeAgorot ?? DEFAULT_BANK_TRANSFER_FEE_AGOROT;
  const fee = params.payoutMethod === 'cash_shop' ? 0 : disclosedBankFee;
  const bankPatch = params.payoutMethod === 'bank_transfer'
    ? {
        ...(params.bankName !== undefined ? { bankName: params.bankName?.trim() || null } : {}),
        ...(params.bankIban !== undefined ? { bankIban: params.bankIban?.trim().replace(/\s+/g, '').toUpperCase() || null } : {}),
        ...(params.bankHolderName !== undefined ? { bankHolderName: params.bankHolderName?.trim() || null } : {}),
      }
    : {};
  deps.db
    .update(users)
    .set({ payoutMethod: params.payoutMethod, bankTransferFeeAgorot: fee, ...bankPatch })
    .where(eq(users.id, sellerId))
    .run();
  const updated = deps.db
    .select({ bankName: users.bankName, bankIban: users.bankIban, bankHolderName: users.bankHolderName })
    .from(users).where(eq(users.id, sellerId)).get();
  return {
    ok: true as const,
    payoutMethod: params.payoutMethod,
    bankTransferFeeAgorot: fee,
    disclosedBankTransferFeeAgorot: disclosedBankFee,
    bankName: updated?.bankName ?? null,
    bankIban: updated?.bankIban ?? null,
    bankHolderName: updated?.bankHolderName ?? null,
  };
}

/**
 * Generates an auditable weekly settlement run for cleared, undisputed seller entries
 * using settlement_allocations so historical ledger entries remain strictly immutable.
 */
