import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { type DisputeRemedy, type DisputeResponseKind, type DisputeStatus } from '../../domain/disputes/rules';
import { disputeCases, disputeResponses } from '../db/dispute-schema';
import { disputeHolds, orderItems, orders, users } from '../db/schema';
import {
  type DisputeServiceDeps,
  type DisputeActor,
  isStaffActor,
  parseEvidenceJson,
  getParticipantRole,
  toDisputeSummaryDto,
} from './dispute-context';
import { getBuyerReliabilityView } from './dispute-reliability';

export function listDisputeCases(
  deps: DisputeServiceDeps,
  actor: DisputeActor,
  options?: { status?: DisputeStatus; orderId?: string; staffScope?: boolean },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const isStaff = isStaffActor(actor);
  const queryAll = isStaff && options?.staffScope !== false;

  let rows = queryAll
    ? deps.db.select().from(disputeCases).orderBy(desc(disputeCases.createdAt)).all()
    : deps.db
        .select()
        .from(disputeCases)
        .where(or(eq(disputeCases.buyerId, actor.id), eq(disputeCases.sellerId, actor.id)))
        .orderBy(desc(disputeCases.createdAt))
        .all();

  if (options?.status) {
    rows = rows.filter((r) => r.status === options.status);
  }
  if (options?.orderId) {
    rows = rows.filter((r) => r.orderId === options.orderId);
  }

  if (rows.length === 0) {
    return { items: [] };
  }

  const orderIds = Array.from(new Set(rows.map((r) => r.orderId)));
  const orderRows = deps.db.select().from(orders).where(inArray(orders.id, orderIds)).all();
  const orderMap = new Map(orderRows.map((o) => [o.id, o]));

  const itemRows = deps.db
    .select({ orderId: orderItems.orderId, titleArSnapshot: orderItems.titleArSnapshot })
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds))
    .all();

  const userIds = Array.from(new Set(rows.flatMap((r) => [r.buyerId, r.sellerId])));
  const userRows = deps.db
    .select({ id: users.id, aliasName: users.aliasName, shopName: users.shopName })
    .from(users)
    .where(inArray(users.id, userIds))
    .all();
  const userMap = new Map(userRows.map((u) => [u.id, u]));

  const disputeIds = rows.map((r) => r.id);
  const respRows = deps.db
    .select({ disputeId: disputeResponses.disputeId, kind: disputeResponses.kind })
    .from(disputeResponses)
    .where(inArray(disputeResponses.disputeId, disputeIds))
    .all();
  const respCounts = new Map<string, number>();
  for (const r of respRows) {
    if (!isStaff && r.kind === 'admin_note') continue;
    respCounts.set(r.disputeId, (respCounts.get(r.disputeId) ?? 0) + 1);
  }

  return {
    items: rows.map((row) => {
      const ord = orderMap.get(row.orderId);
      const buyer = userMap.get(row.buyerId);
      const seller = userMap.get(row.sellerId);
      const firstItem = itemRows.find((it) => it.orderId === row.orderId);

      return toDisputeSummaryDto(row, ord, nowIso, {
        buyerAlias: buyer?.aliasName ?? 'مشتري',
        sellerDisplayName:
          ord?.sellerChannel === 'merchant' && seller?.shopName
            ? seller.shopName
            : (seller?.aliasName ?? 'بائع'),
        primaryTitleAr: firstItem?.titleArSnapshot ?? `طلب #${row.orderId.slice(0, 8)}`,
        responseCount: respCounts.get(row.id) ?? 0,
      });
    }),
  };
}

export function getDisputeCaseDetail(
  deps: DisputeServiceDeps,
  actor: DisputeActor,
  disputeId: string,
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const row = deps.db.select().from(disputeCases).where(eq(disputeCases.id, disputeId)).get();
  if (!row) {
    return { ok: false as const, status: 404 as const, error: 'قضية النزاع غير موجودة.' };
  }

  const participantRole = getParticipantRole(actor, row.buyerId, row.sellerId);
  if (!participantRole) {
    return {
      ok: false as const,
      status: 403 as const,
      error: 'هذه الشكوى خاصة ولا تملك صلاحية الاطلاع عليها.',
    };
  }

  const order = deps.db.select().from(orders).where(eq(orders.id, row.orderId)).get();
  const items = order
    ? deps.db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).all()
    : [];

  const responses = deps.db
    .select()
    .from(disputeResponses)
    .where(eq(disputeResponses.disputeId, row.id))
    .orderBy(asc(disputeResponses.createdAt), asc(sql`rowid`))
    .all()
    .filter(response => isStaffActor(actor) || response.kind !== 'admin_note');

  const userIds = Array.from(
    new Set([row.buyerId, row.sellerId, ...responses.map((r) => r.authorId)]),
  );
  const userRows = deps.db
    .select({ id: users.id, aliasName: users.aliasName, shopName: users.shopName })
    .from(users)
    .where(inArray(users.id, userIds))
    .all();
  const userMap = new Map(userRows.map((u) => [u.id, u]));

  const activeHold = deps.db
    .select()
    .from(disputeHolds)
    .where(and(eq(disputeHolds.orderId, row.orderId), eq(disputeHolds.status, 'active')))
    .get();

  const buyer = userMap.get(row.buyerId);
  const seller = userMap.get(row.sellerId);
  const isStaff = isStaffActor(actor);

  // Private buyer reliability is ONLY included for staff/admin
  const buyerReliability = isStaff ? getBuyerReliabilityView(deps, row.buyerId) : undefined;

  return {
    ok: true as const,
    dispute: toDisputeSummaryDto(row, order, nowIso, {
      buyerAlias: buyer?.aliasName ?? 'مشتري',
      sellerDisplayName:
        order?.sellerChannel === 'merchant' && seller?.shopName
          ? seller.shopName
          : (seller?.aliasName ?? 'بائع'),
      primaryTitleAr: items[0]?.titleArSnapshot ?? `طلب #${row.orderId.slice(0, 8)}`,
      responseCount: responses.length,
    }),
    order: order
      ? {
          id: order.id,
          sellerChannel: order.sellerChannel,
          serviceMode: order.serviceMode,
          fulfillmentMethod: order.fulfillmentMethod,
          status: order.status,
          paymentStatus: order.paymentStatus,
          custodyStatus: order.custodyStatus,
          subtotalAgorot: order.subtotalAgorot,
          deliveryFeeAgorot: order.deliveryFeeAgorot,
          returnPolicyCode: order.returnPolicyCode,
          returnWindowHours: order.returnWindowHours,
          isDisputed: order.isDisputed,
          handedOverAt: order.handedOverAt,
          items: items.map((it) => ({
            id: it.id,
            titleArSnapshot: it.titleArSnapshot,
            sizeLabel: it.sizeLabel,
            colorAr: it.colorAr,
            quantity: it.quantity,
            unitPriceAgorot: it.unitPriceAgorot,
            lineTotalAgorot: it.lineTotalAgorot,
          })),
        }
      : null,
    activeHold: isStaff && activeHold
      ? {
          id: activeHold.id,
          amountAgorot: activeHold.amountAgorot,
          status: activeHold.status,
          openedAt: activeHold.openedAt,
        }
      : null,
    responses: responses.map((r) => ({
      id: r.id,
      disputeId: r.disputeId,
      authorId: r.authorId,
      authorAlias: userMap.get(r.authorId)?.aliasName ?? 'مستخدم',
      authorRole: r.authorRole,
      kind: r.kind as DisputeResponseKind,
      bodyAr: r.bodyAr,
      evidence: parseEvidenceJson(r.evidenceJson),
      proposedRemedy: (r.proposedRemedy as DisputeRemedy | null) ?? null,
      proposedAmountAgorot: r.proposedAmountAgorot,
      createdAt: r.createdAt,
    })),
    ...(buyerReliability ? { buyerReliability } : {}),
  };
}
