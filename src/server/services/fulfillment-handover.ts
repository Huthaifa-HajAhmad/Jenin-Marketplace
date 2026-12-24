import { getHeldCase } from './held-case';
import { placeOrderDisputeHold } from './settlement-holds';
import crypto from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { canCompleteHandover } from '../../domain/orders/state-machine';
import { computeReturnWindowHours } from '../../domain/settlement/ledger';
import { formatShekels } from '../../shared/arabic/normalize';
import { cashCollectionEvents, ledgerEntries, listingVariants, orderItems, orders, users } from '../db/schema';
import { isParcelIncomplete } from './parcel-fee';
import { withBuyerContact } from './order-delivery';
import { executorFor } from './verified-payment';
import { canonicalReceiptKey, detectPaymentChannel, normalizeReceiptRef } from './receipt-ref';

import { evaluateConsolidationGroupStatus, type FulfillmentServiceDeps } from './fulfillment-consolidation';

export async function completeOrderHandover(
  deps: FulfillmentServiceDeps,
  staffId: string,
  orderId: string,
  params: {
    custodian: 'shop' | 'courier';
    actualCollectedAgorot: number;
    deliveryFeeAgorot: number;
    inboundCostAgorot?: number;
    receiptRef?: string;
    notes?: string;
    idempotencyKey?: string;
  },
) {
  const now = (deps.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const inboundCost = Math.max(0, Math.trunc(params.inboundCostAgorot ?? 0));

  const validateHandoverPreconditions = () => {
    const order = deps.db.select().from(orders).where(eq(orders.id, orderId)).get();
    if (!order) {
      return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
    }

    const guard = canCompleteHandover(
      {
        status: order.status,
        custodyStatus: order.custodyStatus,
        paymentStatus: order.paymentStatus,
        fulfillmentMethod: order.fulfillmentMethod,
        quotedDeliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
      },
      { custodian: params.custodian, deliveryFeeAgorot: params.deliveryFeeAgorot },
    );
    if (!guard.ok) {
      return guard;
    }
    if (isParcelIncomplete(deps.db, order)) {
      return { ok: false as const, status: 409 as const, error: 'بقية قطع هذا الطرد لم تصل بعد. انتظر وصولها، أو حتى يختار المشتري الشحن المنفصل.' };
    }

    const expectedTotal = order.subtotalAgorot + order.quotedDeliveryFeeAgorot;
    const variance = params.actualCollectedAgorot - expectedTotal;
    if (variance !== 0) {
      return {
        ok: false as const,
        status: 409 as const,
        error: `يوجد فرق غير مفسّر في التحصيل (\u2066${formatShekels(variance)}\u2069). يجب مطابقة المقبوض (\u2066${formatShekels(expectedTotal)}\u2069) قبل إتمام التسليم.`,
      };
    }

    const items = deps.db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
    for (const item of items) {
      const variant = deps.db
        .select()
        .from(listingVariants)
        .where(eq(listingVariants.id, item.variantId))
        .get();
      if (!variant || variant.physicalStock < item.quantity) {
        return {
          ok: false as const,
          status: 409 as const,
          error: `المخزون الفعلي للقطعة (${item.titleArSnapshot}) أقل من الكمية المطلوبة للتسليم.`,
        };
      }
      const activeAlloc = deps.sqlite
        .prepare(
          `SELECT id FROM inventory_reservations
           WHERE order_id = ? AND variant_id = ? AND kind = 'order_allocation' AND status = 'active' AND qty = ?
           LIMIT 1`,
        )
        .get(order.id, item.variantId, item.quantity) as { id: string } | undefined;
      if (!activeAlloc) {
        return {
          ok: false as const,
          status: 409 as const,
          error: 'حجز الطلب المخزني غير مكتمل أو تم تحريره مسبقاً.',
        };
      }
    }

    return {
      ok: true as const,
      data: {
        order,
        items,
        amountAgorot: expectedTotal,
      },
    };
  };

  return executorFor(deps.cashProvider)({
    request: params,
    manualReceipt: params?.receiptRef ? normalizeReceiptRef(params.receiptRef) : undefined,
    db: deps.db,
    sqlite: deps.sqlite,
    idempotencyKey: params.idempotencyKey,
    operationType: 'order_collection',
    entityId: orderId,
    nowIso,
    prepareTx: validateHandoverPreconditions,
    runExternal: async (prep) =>
      params.receiptRef?.trim()
        ? { receiptRef: normalizeReceiptRef(params.receiptRef) }
        : deps.cashProvider.recordCollection({
            orderId: prep.order.id,
            custodian: params.custodian,
            expectedAgorot: prep.amountAgorot,
            actualCollectedAgorot: params.actualCollectedAgorot,
          }),
    commitTx: ({ operationId, external }) => {
      const recheck = validateHandoverPreconditions();
      if (!recheck.ok) {
        return recheck;
      }

      const { order, items, amountAgorot: expectedTotal } = recheck.data;
      const returnHours =
        order.sellerChannel === 'merchant'
          ? (deps.merchantReturnWindowHours ?? deps.returnWindowHours ?? order.returnWindowHours ?? computeReturnWindowHours('merchant'))
          : (deps.returnWindowHours ?? order.returnWindowHours ?? computeReturnWindowHours('personal'));
      const eligibleAt = new Date(now.getTime() + returnHours * 60 * 60 * 1000).toISOString();

      for (const item of items) {
        const deducted = deps.sqlite
          .prepare(
            `UPDATE listing_variants
             SET physical_stock = physical_stock - ?
             WHERE id = ? AND physical_stock >= ?`,
          )
          .run(item.quantity, item.variantId, item.quantity);
        if (deducted.changes !== 1) {
          throw new Error(`Stock deduction inconsistency for variant ${item.variantId}`);
        }
      }

      const converted = deps.sqlite
        .prepare(
          `UPDATE inventory_reservations
           SET status = 'converted', updated_at = ?
           WHERE order_id = ? AND kind = 'order_allocation' AND status = 'active'`,
        )
        .run(nowIso, order.id);
      if (converted.changes !== items.length) {
        throw new Error(`Allocation conversion mismatch for order ${order.id}`);
      }

      const orderCommission =
        items.length > 0 ? items.reduce((s, it) => s + it.commissionAgorot, 0) : order.commissionAgorot;
      const nextProceeds = order.subtotalAgorot - orderCommission - inboundCost;

      deps.db
        .update(orders)
        .set({
          status: 'completed',
          custodyStatus: 'handed_over',
          paymentStatus: 'collected',
          handedOverAt: nowIso,
          deliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
          inboundCostAgorot: inboundCost,
          commissionAgorot: orderCommission,
          sellerProceedsAgorot: nextProceeds,
          updatedAt: nowIso,
        })
        .where(eq(orders.id, order.id))
        .run();

      const seller = deps.db.select().from(users).where(eq(users.id, order.sellerId)).get();
      if (seller) {
        deps.db
          .update(users)
          .set({ completedSalesCount: seller.completedSalesCount + 1 })
          .where(eq(users.id, seller.id))
          .run();
      }

      deps.db
        .insert(cashCollectionEvents)
        .values({
          id: `csh_${crypto.randomUUID()}`,
          orderId: order.id,
          operationId,
          eventType: params.custodian === 'shop' ? 'shop_receipt' : 'courier_collection',
          custodian: params.custodian,
          receiptRef: external.receiptRef,
          receiptKey: canonicalReceiptKey(external.receiptRef),
          paymentChannel: detectPaymentChannel(external.receiptRef),
          expectedAgorot: expectedTotal,
          actualAgorot: params.actualCollectedAgorot,
          deliveryFeeAgorot: order.quotedDeliveryFeeAgorot,
          varianceAgorot: 0,
          recordedById: staffId,
          notes: params.notes ?? null,
          createdAt: nowIso,
        })
        .run();

      const policySnapshot = JSON.stringify({
        sellerChannel: order.sellerChannel,
        serviceMode: order.serviceMode,
        commissionRateBps: order.commissionRateBps,
        returnPolicyCode: order.returnPolicyCode,
        returnWindowHours: returnHours,
      });

      deps.db
        .insert(ledgerEntries)
        .values({
          id: `ldg_${crypto.randomUUID()}`,
          sellerId: order.sellerId,
          orderId: order.id,
          entryType: 'order_gross_collected',
          amountAgorot: order.subtotalAgorot,
          eligibleAt,
          policySnapshotJson: policySnapshot,
          descriptionAr: `تحصيل قيمة طلب مكتمل #${order.id.slice(0, 8)}`,
          createdAt: nowIso,
        })
        .run();

      if (orderCommission > 0) {
        deps.db
          .insert(ledgerEntries)
          .values({
            id: `ldg_${crypto.randomUUID()}`,
            sellerId: order.sellerId,
            orderId: order.id,
            entryType: 'platform_commission',
            amountAgorot: -orderCommission,
            eligibleAt,
            policySnapshotJson: policySnapshot,
            descriptionAr:
              order.serviceMode === 'managed'
                ? 'عمولة خدمة «خلّيها علينا» شاملة الفحص (20%)'
                : 'عمولة البيع الثابتة (5%)',
            createdAt: nowIso,
          })
          .run();
      }

      if (inboundCost > 0) {
        deps.db
          .insert(ledgerEntries)
          .values({
            id: `ldg_${crypto.randomUUID()}`,
            sellerId: order.sellerId,
            orderId: order.id,
            entryType: 'inbound_transport_deduction',
            amountAgorot: -inboundCost,
            eligibleAt,
            policySnapshotJson: policySnapshot,
            descriptionAr: 'خصم تكلفة النقل الوارد المتفق عليها',
            createdAt: nowIso,
          })
          .run();
      }

      const complaint = getHeldCase(deps.db, order.id);
      if (complaint) {
        const hold = placeOrderDisputeHold(deps, staffId, 'staff', order.id, 'شكوى قائمة عند التسليم');
        if (!hold.ok) return hold;
      }
      evaluateConsolidationGroupStatus(deps.db, order.checkoutGroupId, now);

      return {
        ok: true as const,
        orderId: order.id,
        receiptRef: external.receiptRef,
        eligibleAt,
        sellerProceedsAgorot: nextProceeds,
      };
    },
  });
}

export function listAdminOrders(deps: Omit<FulfillmentServiceDeps, 'cashProvider'>) {
  const orderRows = deps.db.select().from(orders).all();
  if (orderRows.length === 0) return [];
  const items = deps.db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderRows.map((o) => o.id)))
    .all();

  const itemMap = new Map<string, typeof items>();
  for (const it of items) {
    const arr = itemMap.get(it.orderId) ?? [];
    arr.push(it);
    itemMap.set(it.orderId, arr);
  }

  return withBuyerContact(deps.db, orderRows)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((o) => ({ ...o, items: itemMap.get(o.id) ?? [] }));
}
