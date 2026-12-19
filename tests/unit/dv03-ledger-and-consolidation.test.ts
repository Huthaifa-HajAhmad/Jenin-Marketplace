import { describe, expect, it } from 'vitest';
import {
  computeCollectionDeadline,
  computeConsolidationDeadline,
  computeDueCollectionReminders,
  validateDelayChoice,
} from '../../src/domain/orders/consolidation';
import { computeSellerStatement, type LedgerEntryRecord } from '../../src/domain/settlement/ledger';

describe('Append-only seller ledger reconciliation', () => {
  it('reproduces the 02-business-requirements illustrative weekly statement (₪797.50)', () => {
    const cutoff = '2026-12-20T12:00:00.000Z';
    const cleared = '2026-12-19T12:00:00.000Z';
    const pending = '2026-12-22T12:00:00.000Z';

    const entries: LedgerEntryRecord[] = [
      {
        id: '1',
        sellerId: 's1',
        orderId: 'o1',
        inspectionId: null,
        settlementId: null,
        entryType: 'order_gross_collected',
        amountAgorot: 85000,
        eligibleAt: cleared,
        descriptionAr: 'مبيعات مؤهلة',
        createdAt: cleared,
      },
      {
        id: '2',
        sellerId: 's1',
        orderId: 'o1',
        inspectionId: null,
        settlementId: null,
        entryType: 'platform_commission',
        amountAgorot: -4250,
        eligibleAt: cleared,
        descriptionAr: 'عمولة 5%',
        createdAt: cleared,
      },
      {
        id: '3',
        sellerId: 's1',
        orderId: 'o2',
        inspectionId: null,
        settlementId: null,
        entryType: 'order_gross_collected',
        amountAgorot: 15000,
        eligibleAt: cleared,
        descriptionAr: 'طلب مسترد لاحقاً',
        createdAt: cleared,
      },
      {
        id: '4',
        sellerId: 's1',
        orderId: 'o2',
        inspectionId: null,
        settlementId: null,
        entryType: 'platform_commission',
        amountAgorot: -750,
        eligibleAt: cleared,
        descriptionAr: 'عمولة',
        createdAt: cleared,
      },
      {
        id: '5',
        sellerId: 's1',
        orderId: 'o2',
        inspectionId: null,
        settlementId: null,
        entryType: 'full_refund_gross_reversal',
        amountAgorot: -15000,
        eligibleAt: cleared,
        descriptionAr: 'رد قيمة الطلب',
        createdAt: cleared,
      },
      {
        id: '6',
        sellerId: 's1',
        orderId: 'o2',
        inspectionId: null,
        settlementId: null,
        entryType: 'full_refund_commission_reversal',
        amountAgorot: 750,
        eligibleAt: cleared,
        descriptionAr: 'عكس العمولة',
        createdAt: cleared,
      },
      {
        id: '7',
        sellerId: 's1',
        orderId: 'o3',
        inspectionId: null,
        settlementId: null,
        entryType: 'order_gross_collected',
        amountAgorot: 20000,
        eligibleAt: pending,
        descriptionAr: 'بانتظار الأهلية',
        createdAt: cleared,
      },
      {
        id: '8',
        sellerId: 's1',
        orderId: null,
        inspectionId: 'i1',
        settlementId: null,
        entryType: 'inspection_fee_seller',
        amountAgorot: -500,
        eligibleAt: cleared,
        descriptionAr: 'فحص على البائع 1',
        createdAt: cleared,
      },
      {
        id: '9',
        sellerId: 's1',
        orderId: null,
        inspectionId: 'i2',
        settlementId: null,
        entryType: 'inspection_fee_seller',
        amountAgorot: -500,
        eligibleAt: cleared,
        descriptionAr: 'فحص على البائع 2',
        createdAt: cleared,
      },
    ];

    const stmt = computeSellerStatement(entries, cutoff);
    expect(stmt.grossRecordedAgorot).toBe(120000);
    expect(stmt.refundedAgorot).toBe(-15000);
    expect(stmt.pendingEligibilityAgorot).toBe(20000);
    expect(stmt.eligibleSalesGrossAgorot).toBe(85000);
    expect(stmt.commissionNetAgorot).toBe(-4250);
    expect(stmt.inspectionDeductionsAgorot).toBe(-1000);
    expect(stmt.eligiblePayableAgorot).toBe(79750);
    expect(stmt.reconciliationDiffAgorot).toBe(0);
  });

  it('keeps managed ₪100 sale at ₪80 net without duplicate inspection fee', () => {
    const cutoff = '2026-12-20T12:00:00.000Z';
    const stmt = computeSellerStatement(
      [
        {
          id: 'm1',
          sellerId: 's1',
          orderId: 'o1',
          inspectionId: null,
          settlementId: null,
          entryType: 'order_gross_collected',
          amountAgorot: 10000,
          eligibleAt: cutoff,
          descriptionAr: 'مبيع مُدار',
          createdAt: cutoff,
        },
        {
          id: 'm2',
          sellerId: 's1',
          orderId: 'o1',
          inspectionId: null,
          settlementId: null,
          entryType: 'platform_commission',
          amountAgorot: -2000,
          eligibleAt: cutoff,
          descriptionAr: 'عمولة البيع المُدار 20%',
          createdAt: cutoff,
        },
      ],
      cutoff,
    );
    expect(stmt.eligiblePayableAgorot).toBe(8000);
    expect(stmt.reconciliationDiffAgorot).toBe(0);
  });
});

describe('Consolidation and collection 7-day clocks and delay choices', () => {
  it('computes separate 7-day consolidation and collection deadlines plus days 3, 5, 6 reminders', () => {
    const arrival = new Date('2026-12-01T10:00:00.000Z');
    expect(computeConsolidationDeadline(arrival)).toBe('2026-12-08T10:00:00.000Z');

    const ready = new Date('2026-12-04T10:00:00.000Z');
    expect(computeCollectionDeadline(ready)).toBe('2026-12-11T10:00:00.000Z');

    expect(computeDueCollectionReminders(ready, new Date('2026-12-07T10:00:00.000Z'), [])).toEqual([3]);
    expect(computeDueCollectionReminders(ready, new Date('2026-12-10T10:00:00.000Z'), [3])).toEqual([5, 6]);
  });

  it('rejects split_delivery without explicit buyer consent to the extra shipping charge', () => {
    expect(
      validateDelayChoice('split_delivery', { consentGiven: false, requiredExtraFeeAgorot: 2000 }).ok,
    ).toBe(false);
    expect(
      validateDelayChoice('split_delivery', {
        consentGiven: true,
        consentedExtraFeeAgorot: 1000,
        requiredExtraFeeAgorot: 2000,
      }).ok,
    ).toBe(false);
    expect(
      validateDelayChoice('split_delivery', {
        consentGiven: true,
        consentedExtraFeeAgorot: 2000,
        requiredExtraFeeAgorot: 2000,
      }),
    ).toEqual({ ok: true, extraFeeAgorot: 2000 });
    expect(validateDelayChoice('cancel_missing', { requiredExtraFeeAgorot: 2000 })).toEqual({
      ok: true,
      extraFeeAgorot: 0,
    });
  });
});
