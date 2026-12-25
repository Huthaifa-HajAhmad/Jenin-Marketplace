import { getHeldCase } from './held-case';
import crypto from 'node:crypto';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import {
  ACTIVE_DISPUTE_STATUSES,
  DISPUTE_REASON_LABELS_AR,
  canOpenComplaint,
  computeDisputeResponseDueAt,
  type DisputeReason,
  type DisputeRemedy,
} from '../../domain/disputes/rules';
import type { DisputeEvidenceItem } from '../../shared/contracts/disputes';
import { disputeCases } from '../db/dispute-schema';
import { disputeHolds, orderItems, orders, users } from '../db/schema';
import * as settlementService from './settlement-service';
import {
  type DisputeServiceDeps,
  type DisputeActor,
  isStaffActor,
  getParticipantRole,
  toDisputeSummaryDto,
} from './dispute-context';

const MAX_LISTED_ORDERS = 100;

/** The newest orders of this person, or of everybody for staff. `linkedOrderId` comes from a link and is listed even when it is older. */
export function listAccessibleOrdersForDisputes(deps: DisputeServiceDeps, actor: DisputeActor, linkedOrderId = '') {
  const isStaff = isStaffActor(actor);
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const orderRows = deps.db
    .select()
    .from(orders)
    .where(isStaff ? undefined : or(eq(orders.buyerId, actor.id), eq(orders.sellerId, actor.id)))
    .orderBy(desc(eq(orders.id, linkedOrderId)), desc(orders.createdAt))
    .limit(MAX_LISTED_ORDERS)
    .all();

  if (orderRows.length === 0) {
    return { items: [] };
  }

  const orderIds = orderRows.map((o) => o.id);
  const allItems = deps.db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds))
    .all();

  const existingDisputes = deps.db
    .select({
      id: disputeCases.id,
      orderId: disputeCases.orderId,
      status: disputeCases.status,
      createdAt: disputeCases.createdAt,
      refundProcessingStatus: disputeCases.refundProcessingStatus,
    })
    .from(disputeCases)
    .where(inArray(disputeCases.orderId, orderIds))
    .all();

  const userIds = Array.from(new Set(orderRows.flatMap((o) => [o.buyerId, o.sellerId])));
  const userRows = deps.db
    .select({ id: users.id, aliasName: users.aliasName, shopName: users.shopName })
    .from(users)
    .where(inArray(users.id, userIds))
    .all();
  const userMap = new Map(userRows.map((u) => [u.id, u]));

  return {
    items: orderRows.map((o) => {
      const ordItems = allItems.filter((it) => it.orderId === o.id);
      const activeDispute = existingDisputes.find(
        (d) => d.orderId === o.id && (ACTIVE_DISPUTE_STATUSES.includes(d.status) || d.refundProcessingStatus === 'pending_cash_refund'),
      );
      const buyer = userMap.get(o.buyerId);
      const seller = userMap.get(o.sellerId);
      const firstTitle = ordItems[0]?.titleArSnapshot ?? `طلب #${o.id.slice(0, 8)}`;

      return {
        id: o.id,
        checkoutGroupId: o.checkoutGroupId,
        buyerId: isStaff ? o.buyerId : undefined,
        buyerAlias: buyer?.aliasName ?? 'مشتري',
        sellerId: o.sellerId,
        sellerDisplayName:
          o.sellerChannel === 'merchant' && seller?.shopName
            ? seller.shopName
            : (seller?.aliasName ?? 'بائع'),
        sellerChannel: o.sellerChannel,
        status: o.status,
        paymentStatus: o.paymentStatus,
        custodyStatus: o.custodyStatus,
        subtotalAgorot: o.subtotalAgorot,
        deliveryFeeAgorot: o.deliveryFeeAgorot,
        returnPolicyCode: o.returnPolicyCode,
        returnWindowHours: o.returnWindowHours,
        isDisputed: o.isDisputed,
        handedOverAt: o.handedOverAt,
        createdAt: o.createdAt,
        primaryTitleAr: firstTitle,
        itemCount: ordItems.reduce((s, it) => s + it.quantity, 0),
        actorRole:
          o.buyerId === actor.id ? 'buyer' : o.sellerId === actor.id ? 'seller' : 'staff',
        activeDisputeId: activeDispute?.id ?? null,
        canOpenDispute:
          !activeDispute &&
          canOpenComplaint(o, {
            isStaff,
            earlierComplaintsAt: existingDisputes.filter((d) => d.orderId === o.id).map((d) => d.createdAt),
            nowIso,
          }).ok,
      };
    }),
  };
}

export function openDisputeCase(
  deps: DisputeServiceDeps,
  actor: DisputeActor,
  input: {
    orderId: string;
    reason: DisputeReason;
    requestedRemedy: DisputeRemedy;
    detailsAr: string;
    disputedAmountAgorot?: number;
    evidence?: DisputeEvidenceItem[];
  },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const order = deps.db.select().from(orders).where(eq(orders.id, input.orderId)).get();
  if (!order) {
    return { ok: false as const, status: 404 as const, error: 'الطلب غير موجود.' };
  }

  const participantRole = getParticipantRole(actor, order.buyerId, order.sellerId);
  if (!participantRole) {
    return {
      ok: false as const,
      status: 403 as const,
      error: 'لا تملك صلاحية فتح شكوى على هذا الطلب.',
    };
  }

  if (getHeldCase(deps.db, order.id)) {
    return {
      ok: false as const,
      status: 409 as const,
      error: 'توجد قضية نزاع مفتوحة بالفعل على هذا الطلب.',
    };
  }

  const earlierComplaints = deps.db.select({ createdAt: disputeCases.createdAt }).from(disputeCases)
    .where(eq(disputeCases.orderId, order.id)).all();
  const guard = canOpenComplaint(order, {
    isStaff: isStaffActor(actor),
    earlierComplaintsAt: earlierComplaints.map((earlier) => earlier.createdAt),
    nowIso,
  });
  if (!guard.ok) return { ok: false as const, status: 409 as const, error: guard.error };

  const maxDisputable = order.subtotalAgorot + order.deliveryFeeAgorot;
  const disputedAmountAgorot = input.disputedAmountAgorot ?? order.subtotalAgorot;
  if (disputedAmountAgorot > maxDisputable) {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'المبلغ المتنازع عليه يتجاوز إجمالي قيمة الطلب.',
    };
  }

  let holdPlaced = false;
  let heldAmountAgorot = 0;
  let invalidatedBatches = 0;
  let holdId: string | null = null;

  // Immediately freeze disputed order earnings out of weekly settlement batches using existing placeOrderDisputeHold
  if (order.status === 'completed' && (order.paymentStatus === 'collected' || order.paymentStatus === 'partially_refunded') && !order.isDisputed) {
    const holdRole =
      isStaffActor(actor) || order.buyerId === actor.id ? actor.role : 'staff';
    const holdReason = DISPUTE_REASON_LABELS_AR[input.reason];
    const holdRes = settlementService.placeOrderDisputeHold(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      actor.id,
      holdRole,
      order.id,
      holdReason,
    );
    if (!holdRes.ok) {
      return holdRes;
    }
    holdPlaced = true;
    heldAmountAgorot = holdRes.heldAmountAgorot;
    invalidatedBatches = holdRes.invalidatedBatches;

    const activeHold = deps.db
      .select({ id: disputeHolds.id })
      .from(disputeHolds)
      .where(and(eq(disputeHolds.orderId, order.id), eq(disputeHolds.status, 'active')))
      .get();
    holdId = activeHold?.id ?? null;
  } else if (order.isDisputed) {
    const activeHold = deps.db
      .select({ id: disputeHolds.id, amountAgorot: disputeHolds.amountAgorot })
      .from(disputeHolds)
      .where(and(eq(disputeHolds.orderId, order.id), eq(disputeHolds.status, 'active')))
      .get();
    holdId = activeHold?.id ?? null;
    heldAmountAgorot = activeHold?.amountAgorot ?? 0;
  }

  const disputeId = `dsp_${crypto.randomUUID()}`;
  const responseDueAt = computeDisputeResponseDueAt(nowIso);
  const evidence = input.evidence ?? [];

  deps.db
    .insert(disputeCases)
    .values({
      id: disputeId,
      orderId: order.id,
      buyerId: order.buyerId,
      sellerId: order.sellerId,
      openedById: actor.id,
      openedByRole: participantRole,
      reason: input.reason,
      requestedRemedy: input.requestedRemedy,
      detailsAr: input.detailsAr,
      evidenceJson: JSON.stringify(evidence),
      disputedAmountAgorot,
      holdId,
      status: 'open_awaiting_response',
      responseDueAt,
      refundProcessingStatus: 'not_applicable',
      appealCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .run();

  const created = deps.db
    .select()
    .from(disputeCases)
    .where(eq(disputeCases.id, disputeId))
    .get()!;
  const refreshedOrder = deps.db.select().from(orders).where(eq(orders.id, order.id)).get();

  return {
    ok: true as const,
    dispute: toDisputeSummaryDto(created, refreshedOrder, nowIso),
    holdPlaced,
    ...(isStaffActor(actor) ? { heldAmountAgorot, invalidatedBatches } : {}),
  };
}
