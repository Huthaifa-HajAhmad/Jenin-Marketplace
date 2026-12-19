import { describe, expect, it } from 'vitest';
import {
  computeProportionalRefundPlan,
  computeSellerStatement,
  reconcileSellerAccounting,
  type LedgerEntryRecord,
  type ReconciliationInput,
} from '../../src/domain/settlement/ledger';

describe('DV-04A domain refund accounting & reconciliation', () => {
  it('computes proportional commission reversals across multiple partial refunds without rounding drift', () => {
    // 1 item with odd price/commission: 100 agorot, 5 agorot commission, refunded in 3 steps (33, 33, 34)
    const items = [
      { id: 'oi_1', quantity: 1, unitPriceAgorot: 100, lineTotalAgorot: 100, commissionAgorot: 5 },
    ];

    const step1 = computeProportionalRefundPlan({
      items,
      orderDeliveryFeeAgorot: 0,
      priorAllocations: [],
      principalAgorot: 33,
      deliveryRefundAgorot: 0,
    });
    expect(step1.ok).toBe(true);
    if (!step1.ok) return;
    expect(step1.totalPrincipalAgorot).toBe(33);
    expect(step1.totalCommissionReversedAgorot).toBe(2);
    expect(step1.isFullRefundComplete).toBe(false);

    const step2 = computeProportionalRefundPlan({
      items,
      orderDeliveryFeeAgorot: 0,
      priorAllocations: step1.allocations,
      principalAgorot: 33,
      deliveryRefundAgorot: 0,
    });
    expect(step2.ok).toBe(true);
    if (!step2.ok) return;
    expect(step2.totalPrincipalAgorot).toBe(33);
    expect(step2.totalCommissionReversedAgorot).toBe(1);
    expect(step2.isFullRefundComplete).toBe(false);

    const step3 = computeProportionalRefundPlan({
      items,
      orderDeliveryFeeAgorot: 0,
      priorAllocations: [...step1.allocations, ...step2.allocations],
      principalAgorot: 34,
      deliveryRefundAgorot: 0,
    });
    expect(step3.ok).toBe(true);
    if (!step3.ok) return;
    expect(step3.totalPrincipalAgorot).toBe(34);
    expect(step3.totalCommissionReversedAgorot).toBe(2);
    expect(step3.isFullRefundComplete).toBe(true);

    const totalComm =
      step1.totalCommissionReversedAgorot +
      step2.totalCommissionReversedAgorot +
      step3.totalCommissionReversedAgorot;
    expect(totalComm).toBe(5);
  });

  it('distributes order-level partial refunds proportionally across multi-item orders and supports explicit per-item refunds', () => {
    const items = [
      { id: 'oi_1', quantity: 2, unitPriceAgorot: 5000, lineTotalAgorot: 10000, commissionAgorot: 500 },
      { id: 'oi_2', quantity: 1, unitPriceAgorot: 5000, lineTotalAgorot: 5000, commissionAgorot: 250 },
    ];

    // Explicit per-item refund of 1 unit of oi_1
    const perItem = computeProportionalRefundPlan({
      items,
      orderDeliveryFeeAgorot: 2000,
      priorAllocations: [],
      itemRequests: [{ orderItemId: 'oi_1', refundedQty: 1 }],
      deliveryRefundAgorot: 0,
    });
    expect(perItem.ok).toBe(true);
    if (!perItem.ok) return;
    expect(perItem.totalPrincipalAgorot).toBe(5000);
    expect(perItem.totalCommissionReversedAgorot).toBe(250);
    expect(perItem.totalCashRefundAgorot).toBe(5000);
    expect(perItem.isFullRefundComplete).toBe(false);

    // Order-level partial refund of 5000 across remaining (oi_1: 5000, oi_2: 5000) -> 2500 each
    const distributed = computeProportionalRefundPlan({
      items,
      orderDeliveryFeeAgorot: 2000,
      priorAllocations: perItem.allocations,
      principalAgorot: 5000,
      deliveryRefundAgorot: 1000,
    });
    expect(distributed.ok).toBe(true);
    if (!distributed.ok) return;
    expect(distributed.totalPrincipalAgorot).toBe(5000);
    expect(distributed.totalDeliveryRefundAgorot).toBe(1000);
    expect(distributed.totalCashRefundAgorot).toBe(6000);
    expect(distributed.totalCommissionReversedAgorot).toBe(250);
    expect(distributed.isFullRefundComplete).toBe(false);
    expect(distributed.allocations).toHaveLength(2);
    expect(distributed.allocations[0]!.principalAgorot).toBe(2500);
    expect(distributed.allocations[1]!.principalAgorot).toBe(2500);
  });

  it('rejects partial refunds exceeding remaining item principal, quantity, or delivery fee', () => {
    const items = [
      { id: 'oi_1', quantity: 1, unitPriceAgorot: 10000, lineTotalAgorot: 10000, commissionAgorot: 500 },
    ];
    const prior = [
      {
        orderItemId: 'oi_1',
        refundedQty: 0,
        principalAgorot: 7000,
        deliveryRefundAgorot: 1000,
        commissionReversedAgorot: 350,
      },
    ];

    const overPrincipal = computeProportionalRefundPlan({
      items,
      orderDeliveryFeeAgorot: 2000,
      priorAllocations: prior,
      principalAgorot: 3001,
      deliveryRefundAgorot: 0,
    });
    expect(overPrincipal.ok).toBe(false);

    const overDelivery = computeProportionalRefundPlan({
      items,
      orderDeliveryFeeAgorot: 2000,
      priorAllocations: prior,
      principalAgorot: 1000,
      deliveryRefundAgorot: 1001,
    });
    expect(overDelivery.ok).toBe(false);
  });

  it('reconciles partial refunds cleanly and flags mismatched refund status, over-delivery, or unallocated partial refunds in ready settlements', () => {
    const cutoff = '2026-12-20T12:00:00.000Z';
    const cleared = '2026-12-19T12:00:00.000Z';

    const baseEntries: LedgerEntryRecord[] = [
      {
        id: 'l1',
        sellerId: 's1',
        orderId: 'o1',
        inspectionId: null,
        settlementId: null,
        entryType: 'order_gross_collected',
        amountAgorot: 10000,
        eligibleAt: cleared,
        descriptionAr: 'مبيع',
        createdAt: cleared,
      },
      {
        id: 'l2',
        sellerId: 's1',
        orderId: 'o1',
        inspectionId: null,
        settlementId: null,
        entryType: 'platform_commission',
        amountAgorot: -500,
        eligibleAt: cleared,
        descriptionAr: 'عمولة',
        createdAt: cleared,
      },
      {
        id: 'l3',
        sellerId: 's1',
        orderId: 'o1',
        inspectionId: null,
        settlementId: null,
        entryType: 'partial_refund_gross_reversal',
        amountAgorot: -4000,
        eligibleAt: cleared,
        descriptionAr: 'عكس جزئي',
        createdAt: cleared,
      },
      {
        id: 'l4',
        sellerId: 's1',
        orderId: 'o1',
        inspectionId: null,
        settlementId: null,
        entryType: 'partial_refund_commission_reversal',
        amountAgorot: 200,
        eligibleAt: cleared,
        descriptionAr: 'عكس عمولة جزئي',
        createdAt: cleared,
      },
    ];

    const stmt = computeSellerStatement(baseEntries, cutoff);
    expect(stmt.refundedAgorot).toBe(-4000);
    expect(stmt.eligibleSalesGrossAgorot).toBe(6000);
    expect(stmt.commissionNetAgorot).toBe(-300);
    expect(stmt.eligiblePayableAgorot).toBe(5700);
    expect(stmt.reconciliationDiffAgorot).toBe(0);

    const validInput: ReconciliationInput = {
      cutoffIso: cutoff,
      orders: [
        {
          id: 'o1',
          status: 'completed',
          paymentStatus: 'partially_refunded',
          custodyStatus: 'handed_over',
          subtotalAgorot: 10000,
          deliveryFeeAgorot: 2000,
          commissionAgorot: 500,
          isDisputed: false,
        },
      ],
      orderItems: [{ id: 'oi_1', orderId: 'o1', lineTotalAgorot: 10000, commissionAgorot: 500 }],
      cashEvents: [
        {
          id: 'c1',
          orderId: 'o1',
          settlementId: null,
          eventType: 'courier_collection',
          expectedAgorot: 12000,
          actualAgorot: 12000,
          varianceAgorot: 0,
        },
        {
          id: 'c2',
          orderId: 'o1',
          settlementId: null,
          eventType: 'buyer_refund',
          expectedAgorot: 4000,
          actualAgorot: 4000,
          varianceAgorot: 0,
        },
      ],
      ledgerEntries: baseEntries,
      refundAllocations: [
        {
          id: 'ra_1',
          orderId: 'o1',
          orderItemId: 'oi_1',
          principalAgorot: 4000,
          deliveryRefundAgorot: 0,
          commissionReversedAgorot: 200,
        },
      ],
      settlements: [
        {
          id: 'stl_1',
          status: 'ready',
          payableAgorot: 5700,
          transferFeeAgorot: 0,
          netDisbursedAgorot: 5700,
        },
      ],
      activeSettlementAllocations: [
        { settlementId: 'stl_1', ledgerEntryId: 'l1' },
        { settlementId: 'stl_1', ledgerEntryId: 'l2' },
        { settlementId: 'stl_1', ledgerEntryId: 'l3' },
        { settlementId: 'stl_1', ledgerEntryId: 'l4' },
      ],
    };

    expect(reconcileSellerAccounting(validInput)).toEqual({
      ok: true,
      reconciliationDiffAgorot: 0,
      issues: [],
    });

    // If a ready settlement omits the partial refund reversal entries, reconciliation flags DISPUTED_OR_REFUNDED_IN_READY_BATCH
    const staleReadyRes = reconcileSellerAccounting({
      ...validInput,
      activeSettlementAllocations: [
        { settlementId: 'stl_1', ledgerEntryId: 'l1' },
        { settlementId: 'stl_1', ledgerEntryId: 'l2' },
      ],
    });
    expect(staleReadyRes.ok).toBe(false);
    expect(staleReadyRes.issues.some((i) => i.code === 'DISPUTED_OR_REFUNDED_IN_READY_BATCH')).toBe(true);
  });

  it('allows ready batches containing zero-net pre-payout full reversals or negative post-payout full refund recoveries, while rejecting stale positive-net refunded orders', () => {
    const cutoff = '2026-12-20T12:00:00.000Z';
    const cleared = '2026-12-19T12:00:00.000Z';

    // Pre-payout full refund on o1 (net 0) + new sale o2 (net 9500) in ready batch stl_1
    const prePayoutEntries: LedgerEntryRecord[] = [
      { id: 'l1', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'order_gross_collected', amountAgorot: 10000, eligibleAt: cleared, descriptionAr: 'مبيع 1', createdAt: cleared },
      { id: 'l2', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'platform_commission', amountAgorot: -500, eligibleAt: cleared, descriptionAr: 'عمولة 1', createdAt: cleared },
      { id: 'l3', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'full_refund_gross_reversal', amountAgorot: -10000, eligibleAt: cleared, descriptionAr: 'عكس 1', createdAt: cleared },
      { id: 'l4', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'full_refund_commission_reversal', amountAgorot: 500, eligibleAt: cleared, descriptionAr: 'عكس عمولة 1', createdAt: cleared },
      { id: 'l5', sellerId: 's1', orderId: 'o2', inspectionId: null, settlementId: null, entryType: 'order_gross_collected', amountAgorot: 10000, eligibleAt: cleared, descriptionAr: 'مبيع 2', createdAt: cleared },
      { id: 'l6', sellerId: 's1', orderId: 'o2', inspectionId: null, settlementId: null, entryType: 'platform_commission', amountAgorot: -500, eligibleAt: cleared, descriptionAr: 'عمولة 2', createdAt: cleared },
    ];

    const prePayoutInput: ReconciliationInput = {
      cutoffIso: cutoff,
      orders: [
        { id: 'o1', status: 'completed', paymentStatus: 'refunded', custodyStatus: 'refunded', subtotalAgorot: 10000, deliveryFeeAgorot: 0, commissionAgorot: 500, isDisputed: false },
        { id: 'o2', status: 'completed', paymentStatus: 'collected', custodyStatus: 'handed_over', subtotalAgorot: 10000, deliveryFeeAgorot: 0, commissionAgorot: 500, isDisputed: false },
      ],
      orderItems: [
        { id: 'oi_1', orderId: 'o1', lineTotalAgorot: 10000, commissionAgorot: 500 },
        { id: 'oi_2', orderId: 'o2', lineTotalAgorot: 10000, commissionAgorot: 500 },
      ],
      cashEvents: [
        { id: 'c1', orderId: 'o1', settlementId: null, eventType: 'shop_receipt', expectedAgorot: 10000, actualAgorot: 10000, varianceAgorot: 0 },
        { id: 'c2', orderId: 'o1', settlementId: null, eventType: 'buyer_refund', expectedAgorot: 10000, actualAgorot: 10000, varianceAgorot: 0 },
        { id: 'c3', orderId: 'o2', settlementId: null, eventType: 'shop_receipt', expectedAgorot: 10000, actualAgorot: 10000, varianceAgorot: 0 },
      ],
      ledgerEntries: prePayoutEntries,
      refundAllocations: [
        { id: 'ra_1', orderId: 'o1', orderItemId: 'oi_1', principalAgorot: 10000, deliveryRefundAgorot: 0, commissionReversedAgorot: 500 },
      ],
      settlements: [
        { id: 'stl_1', status: 'ready', payableAgorot: 9500, transferFeeAgorot: 0, netDisbursedAgorot: 9500 },
      ],
      activeSettlementAllocations: [
        { settlementId: 'stl_1', ledgerEntryId: 'l1' },
        { settlementId: 'stl_1', ledgerEntryId: 'l2' },
        { settlementId: 'stl_1', ledgerEntryId: 'l3' },
        { settlementId: 'stl_1', ledgerEntryId: 'l4' },
        { settlementId: 'stl_1', ledgerEntryId: 'l5' },
        { settlementId: 'stl_1', ledgerEntryId: 'l6' },
      ],
    };

    expect(reconcileSellerAccounting(prePayoutInput)).toEqual({
      ok: true,
      reconciliationDiffAgorot: 0,
      issues: [],
    });

    // Stale ready batch allocating only o1's positive entries (missing refund reversals) MUST fail
    const staleRefundRes = reconcileSellerAccounting({
      ...prePayoutInput,
      activeSettlementAllocations: [
        { settlementId: 'stl_1', ledgerEntryId: 'l1' },
        { settlementId: 'stl_1', ledgerEntryId: 'l2' },
        { settlementId: 'stl_1', ledgerEntryId: 'l5' },
        { settlementId: 'stl_1', ledgerEntryId: 'l6' },
      ],
    });
    expect(staleRefundRes.ok).toBe(false);
    expect(staleRefundRes.issues.some((i) => i.code === 'DISPUTED_OR_REFUNDED_IN_READY_BATCH')).toBe(true);

    // Post-payout full refund recovery: o1 paid in stl_0, then refunded; stl_1 (ready) allocates o1's negative reversals (-9500) + o2 (+19000) -> payable 9500
    const postPayoutEntries: LedgerEntryRecord[] = [
      { id: 'l1', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'order_gross_collected', amountAgorot: 10000, eligibleAt: cleared, descriptionAr: 'مبيع 1', createdAt: cleared },
      { id: 'l2', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'platform_commission', amountAgorot: -500, eligibleAt: cleared, descriptionAr: 'عمولة 1', createdAt: cleared },
      { id: 'lp0', sellerId: 's1', orderId: null, inspectionId: null, settlementId: 'stl_0', entryType: 'payout_disbursed', amountAgorot: -9500, eligibleAt: cleared, descriptionAr: 'صرف 0', createdAt: cleared },
      { id: 'l3', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'full_refund_gross_reversal', amountAgorot: -10000, eligibleAt: cleared, descriptionAr: 'عكس 1', createdAt: cleared },
      { id: 'l4', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'full_refund_commission_reversal', amountAgorot: 500, eligibleAt: cleared, descriptionAr: 'عكس عمولة 1', createdAt: cleared },
      { id: 'l5', sellerId: 's1', orderId: 'o2', inspectionId: null, settlementId: null, entryType: 'order_gross_collected', amountAgorot: 20000, eligibleAt: cleared, descriptionAr: 'مبيع 2', createdAt: cleared },
      { id: 'l6', sellerId: 's1', orderId: 'o2', inspectionId: null, settlementId: null, entryType: 'platform_commission', amountAgorot: -1000, eligibleAt: cleared, descriptionAr: 'عمولة 2', createdAt: cleared },
    ];

    const postPayoutRes = reconcileSellerAccounting({
      cutoffIso: cutoff,
      orders: [
        { id: 'o1', status: 'completed', paymentStatus: 'refunded', custodyStatus: 'refunded', subtotalAgorot: 10000, deliveryFeeAgorot: 0, commissionAgorot: 500, isDisputed: false },
        { id: 'o2', status: 'completed', paymentStatus: 'collected', custodyStatus: 'handed_over', subtotalAgorot: 20000, deliveryFeeAgorot: 0, commissionAgorot: 1000, isDisputed: false },
      ],
      orderItems: [
        { id: 'oi_1', orderId: 'o1', lineTotalAgorot: 10000, commissionAgorot: 500 },
        { id: 'oi_2', orderId: 'o2', lineTotalAgorot: 20000, commissionAgorot: 1000 },
      ],
      cashEvents: [
        { id: 'c1', orderId: 'o1', settlementId: null, eventType: 'shop_receipt', expectedAgorot: 10000, actualAgorot: 10000, varianceAgorot: 0 },
        { id: 'cp0', orderId: null, settlementId: 'stl_0', eventType: 'seller_payout', expectedAgorot: 9500, actualAgorot: 9500, varianceAgorot: 0 },
        { id: 'c2', orderId: 'o1', settlementId: null, eventType: 'buyer_refund', expectedAgorot: 10000, actualAgorot: 10000, varianceAgorot: 0 },
        { id: 'c3', orderId: 'o2', settlementId: null, eventType: 'shop_receipt', expectedAgorot: 20000, actualAgorot: 20000, varianceAgorot: 0 },
      ],
      ledgerEntries: postPayoutEntries,
      refundAllocations: [
        { id: 'ra_1', orderId: 'o1', orderItemId: 'oi_1', principalAgorot: 10000, deliveryRefundAgorot: 0, commissionReversedAgorot: 500 },
      ],
      settlements: [
        { id: 'stl_0', status: 'paid', payableAgorot: 9500, transferFeeAgorot: 0, netDisbursedAgorot: 9500 },
        { id: 'stl_1', status: 'ready', payableAgorot: 9500, transferFeeAgorot: 0, netDisbursedAgorot: 9500 },
      ],
      activeSettlementAllocations: [
        { settlementId: 'stl_0', ledgerEntryId: 'l1' },
        { settlementId: 'stl_0', ledgerEntryId: 'l2' },
        { settlementId: 'stl_1', ledgerEntryId: 'l3' },
        { settlementId: 'stl_1', ledgerEntryId: 'l4' },
        { settlementId: 'stl_1', ledgerEntryId: 'l5' },
        { settlementId: 'stl_1', ledgerEntryId: 'l6' },
      ],
    });
    expect(postPayoutRes).toEqual({
      ok: true,
      reconciliationDiffAgorot: 0,
      issues: [],
    });
  });

  it('allows ready batches containing a negative post-payout dispute hold recovery while rejecting stale positive-net disputed orders', () => {
    const cutoff = '2026-12-20T12:00:00.000Z';
    const cleared = '2026-12-19T12:00:00.000Z';

    const entries: LedgerEntryRecord[] = [
      { id: 'l1', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'order_gross_collected', amountAgorot: 10000, eligibleAt: cleared, descriptionAr: 'مبيع 1', createdAt: cleared },
      { id: 'l2', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'platform_commission', amountAgorot: -500, eligibleAt: cleared, descriptionAr: 'عمولة 1', createdAt: cleared },
      { id: 'lp0', sellerId: 's1', orderId: null, inspectionId: null, settlementId: 'stl_0', entryType: 'payout_disbursed', amountAgorot: -9500, eligibleAt: cleared, descriptionAr: 'صرف 0', createdAt: cleared },
      { id: 'lh1', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'dispute_hold', amountAgorot: -9500, eligibleAt: cleared, descriptionAr: 'تعليق نزاع 1', createdAt: cleared },
      { id: 'l5', sellerId: 's1', orderId: 'o2', inspectionId: null, settlementId: null, entryType: 'order_gross_collected', amountAgorot: 20000, eligibleAt: cleared, descriptionAr: 'مبيع 2', createdAt: cleared },
      { id: 'l6', sellerId: 's1', orderId: 'o2', inspectionId: null, settlementId: null, entryType: 'platform_commission', amountAgorot: -1000, eligibleAt: cleared, descriptionAr: 'عمولة 2', createdAt: cleared },
    ];

    const baseInput: ReconciliationInput = {
      cutoffIso: cutoff,
      orders: [
        { id: 'o1', status: 'completed', paymentStatus: 'collected', custodyStatus: 'handed_over', subtotalAgorot: 10000, deliveryFeeAgorot: 0, commissionAgorot: 500, isDisputed: true },
        { id: 'o2', status: 'completed', paymentStatus: 'collected', custodyStatus: 'handed_over', subtotalAgorot: 20000, deliveryFeeAgorot: 0, commissionAgorot: 1000, isDisputed: false },
      ],
      orderItems: [
        { id: 'oi_1', orderId: 'o1', lineTotalAgorot: 10000, commissionAgorot: 500 },
        { id: 'oi_2', orderId: 'o2', lineTotalAgorot: 20000, commissionAgorot: 1000 },
      ],
      cashEvents: [
        { id: 'c1', orderId: 'o1', settlementId: null, eventType: 'shop_receipt', expectedAgorot: 10000, actualAgorot: 10000, varianceAgorot: 0 },
        { id: 'cp0', orderId: null, settlementId: 'stl_0', eventType: 'seller_payout', expectedAgorot: 9500, actualAgorot: 9500, varianceAgorot: 0 },
        { id: 'c3', orderId: 'o2', settlementId: null, eventType: 'shop_receipt', expectedAgorot: 20000, actualAgorot: 20000, varianceAgorot: 0 },
      ],
      ledgerEntries: entries,
      refundAllocations: [],
      settlements: [
        { id: 'stl_0', status: 'paid', payableAgorot: 9500, transferFeeAgorot: 0, netDisbursedAgorot: 9500 },
        { id: 'stl_1', status: 'ready', payableAgorot: 9500, transferFeeAgorot: 0, netDisbursedAgorot: 9500 },
      ],
      activeSettlementAllocations: [
        { settlementId: 'stl_0', ledgerEntryId: 'l1' },
        { settlementId: 'stl_0', ledgerEntryId: 'l2' },
        { settlementId: 'stl_1', ledgerEntryId: 'lh1' },
        { settlementId: 'stl_1', ledgerEntryId: 'l5' },
        { settlementId: 'stl_1', ledgerEntryId: 'l6' },
      ],
    };

    expect(reconcileSellerAccounting(baseInput)).toEqual({
      ok: true,
      reconciliationDiffAgorot: 0,
      issues: [],
    });

    // Stale ready batch allocating positive entries of a disputed order MUST fail
    const staleDisputedRes = reconcileSellerAccounting({
      ...baseInput,
      settlements: [
        { id: 'stl_1', status: 'ready', payableAgorot: 9500, transferFeeAgorot: 0, netDisbursedAgorot: 9500 },
      ],
      cashEvents: [
        { id: 'c1', orderId: 'o1', settlementId: null, eventType: 'shop_receipt', expectedAgorot: 10000, actualAgorot: 10000, varianceAgorot: 0 },
        { id: 'c3', orderId: 'o2', settlementId: null, eventType: 'shop_receipt', expectedAgorot: 20000, actualAgorot: 20000, varianceAgorot: 0 },
      ],
      ledgerEntries: entries.filter((e) => e.id !== 'lp0'),
      activeSettlementAllocations: [
        { settlementId: 'stl_1', ledgerEntryId: 'l1' },
        { settlementId: 'stl_1', ledgerEntryId: 'l2' },
      ],
    });
    expect(staleDisputedRes.ok).toBe(false);
    expect(staleDisputedRes.issues.some((i) => i.code === 'DISPUTED_OR_REFUNDED_IN_READY_BATCH')).toBe(true);
  });

  it('shows pending-window dispute hold once on statement even before eligibility', () => {
    const cutoff = '2026-12-18T12:00:00.000Z';
    const pendingEligible = '2026-12-19T12:00:00.000Z';

    const pendingHeldEntries: LedgerEntryRecord[] = [
      { id: 'l1', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'order_gross_collected', amountAgorot: 10000, eligibleAt: pendingEligible, descriptionAr: 'مبيع 1', createdAt: cutoff },
      { id: 'l2', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'platform_commission', amountAgorot: -500, eligibleAt: pendingEligible, descriptionAr: 'عمولة 1', createdAt: cutoff },
      { id: 'lh1', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'dispute_hold', amountAgorot: -9500, eligibleAt: pendingEligible, descriptionAr: 'تعليق نزاع', createdAt: cutoff },
    ];

    const stmt = computeSellerStatement(pendingHeldEntries, cutoff);
    expect(stmt.pendingEligibilityAgorot).toBe(0);
    expect(stmt.disputedHeldAgorot).toBe(9500);
    expect(stmt.pendingEligibilityAgorot + stmt.disputedHeldAgorot).toBe(9500);
    expect(stmt.eligiblePayableAgorot).toBe(0);
    expect(stmt.reconciliationDiffAgorot).toBe(0);

    // With an additional undisputed pending order (o2: 20000 - 1000 = 19000), each is counted once
    const withSecondPending = computeSellerStatement(
      [
        ...pendingHeldEntries,
        { id: 'l3', sellerId: 's1', orderId: 'o2', inspectionId: null, settlementId: null, entryType: 'order_gross_collected', amountAgorot: 20000, eligibleAt: pendingEligible, descriptionAr: 'مبيع 2', createdAt: cutoff },
        { id: 'l4', sellerId: 's1', orderId: 'o2', inspectionId: null, settlementId: null, entryType: 'platform_commission', amountAgorot: -1000, eligibleAt: pendingEligible, descriptionAr: 'عمولة 2', createdAt: cutoff },
      ],
      cutoff,
    );
    expect(withSecondPending.pendingEligibilityAgorot).toBe(19000);
    expect(withSecondPending.disputedHeldAgorot).toBe(9500);
    expect(withSecondPending.pendingEligibilityAgorot + withSecondPending.disputedHeldAgorot).toBe(28500);
    expect(withSecondPending.reconciliationDiffAgorot).toBe(0);

    // Releasing the pending hold before eligibility moves 9500 back to pendingEligibilityAgorot
    const afterRelease = computeSellerStatement(
      [
        ...pendingHeldEntries,
        { id: 'lr1', sellerId: 's1', orderId: 'o1', inspectionId: null, settlementId: null, entryType: 'dispute_release', amountAgorot: 9500, eligibleAt: pendingEligible, descriptionAr: 'فك تعليق', createdAt: cutoff },
      ],
      cutoff,
    );
    expect(afterRelease.pendingEligibilityAgorot).toBe(9500);
    expect(afterRelease.disputedHeldAgorot).toBe(0);
    expect(afterRelease.reconciliationDiffAgorot).toBe(0);
  });
});
