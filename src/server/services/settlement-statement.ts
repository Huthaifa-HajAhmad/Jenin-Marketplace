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
  const seller = deps.db
    .select({ bankName: users.bankName, bankIban: users.bankIban, bankHolderName: users.bankHolderName })
    .from(users).where(eq(users.id, sellerId)).get();
  if (!seller) {
    return { ok: false as const, status: 404 as const, error: 'البائع غير موجود.' };
  }
  const disclosedBankFee = deps.defaultBankTransferFeeAgorot ?? DEFAULT_BANK_TRANSFER_FEE_AGOROT;
  const fee = params.payoutMethod === 'cash_shop' ? 0 : disclosedBankFee;
  const nextBankName = params.bankName !== undefined ? (params.bankName?.trim() || null) : seller.bankName;
  const nextBankHolderName = params.bankHolderName !== undefined ? (params.bankHolderName?.trim() || null) : seller.bankHolderName;
  const nextBankIban = params.bankIban !== undefined
    ? (params.bankIban?.trim().replace(/[\s-]+/g, '').toUpperCase() || null)
    : seller.bankIban;

  if (params.payoutMethod === 'bank_transfer') {
    const validName = (val: string | null) => val !== null && val.length >= 2 && /\p{L}/u.test(val);
    const validIban = nextBankIban !== null && /^([A-Z]{2}\d{2}[A-Z0-9]{10,30}|\d{6,30})$/.test(nextBankIban);
    if (!validName(nextBankName) || !validName(nextBankHolderName) || !validIban) {
      return {
        ok: false as const,
        status: 400 as const,
        error: 'أدخل اسم البنك واسم صاحب الحساب ورقم حساب أو IBAN صالحاً لتفعيل التحويل البنكي.',
      };
    }
  }

  const bankPatch = params.payoutMethod === 'bank_transfer'
    ? { bankName: nextBankName, bankIban: nextBankIban, bankHolderName: nextBankHolderName }
    : {};
  deps.db
    .update(users)
    .set({ payoutMethod: params.payoutMethod, bankTransferFeeAgorot: fee, ...bankPatch })
    .where(eq(users.id, sellerId))
    .run();
  return {
    ok: true as const,
    payoutMethod: params.payoutMethod,
    bankTransferFeeAgorot: fee,
    disclosedBankTransferFeeAgorot: disclosedBankFee,
    bankName: params.payoutMethod === 'bank_transfer' ? nextBankName : seller.bankName,
    bankIban: params.payoutMethod === 'bank_transfer' ? nextBankIban : seller.bankIban,
    bankHolderName: params.payoutMethod === 'bank_transfer' ? nextBankHolderName : seller.bankHolderName,
  };
}

/**
 * Generates an auditable weekly settlement run for cleared, undisputed seller entries
 * using settlement_allocations so historical ledger entries remain strictly immutable.
 */
