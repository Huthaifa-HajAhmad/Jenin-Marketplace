import { getHeldCase } from './held-case';
import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { canSubmitAppeal, isRefundRemedy, type DisputeRemedy, type DisputeStatus } from '../../domain/disputes/rules';
import type { DisputeEvidenceItem } from '../../shared/contracts/disputes';
import { disputeCases, disputeResponses } from '../db/dispute-schema';
import { disputeHolds, orders } from '../db/schema';
import * as settlementService from './settlement-service';
import {
  type DisputeServiceDeps,
  type DisputeActor,
  isStaffActor,
  toDisputeSummaryDto,
} from './dispute-context';
import { refundDecision } from './dispute-decisions';

export function submitDisputeAppeal(
  deps: DisputeServiceDeps,
  actor: DisputeActor,
  disputeId: string,
  input: { reasonAr: string; evidence?: DisputeEvidenceItem[] },
) {
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const row = deps.db.select().from(disputeCases).where(eq(disputeCases.id, disputeId)).get();
  if (!row) {
    return { ok: false as const, status: 404 as const, error: 'قضية النزاع غير موجودة.' };
  }

  if (actor.id !== row.buyerId && actor.id !== row.sellerId) {
    return {
      ok: false as const,
      status: 403 as const,
      error: 'تقديم الاستئناف مخصص لطرفي النزاع فقط.',
    };
  }

  const held = getHeldCase(deps.db, row.orderId);
  if (row.refundProcessingStatus === 'completed' || (held && held.id !== row.id)) {
    return { ok: false as const, status: 409 as const, error: 'تم صرف المبلغ أو توجد قضية أخرى مفتوحة.' };
  }
  const gate = canSubmitAppeal({
    status: row.status as DisputeStatus,
    appealCount: row.appealCount,
  });
  if (!gate.ok) {
    return { ok: false as const, status: 409 as const, error: gate.error };
  }

  // If a prior dismissal released the hold, re-freeze the collected order during appeal review
  const order = deps.db.select().from(orders).where(eq(orders.id, row.orderId)).get();
  let holdId = row.holdId;
  if (order && order.status === 'completed' && (order.paymentStatus === 'collected' || order.paymentStatus === 'partially_refunded') && !order.isDisputed) {
    const holdRole = order.buyerId === actor.id ? actor.role : 'staff';
    const holdRes = settlementService.placeOrderDisputeHold(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      actor.id,
      holdRole,
      order.id,
      `إعادة تعليق تسوية لاستئناف القضية #${row.id.slice(0, 8)}`,
    );
    if (!holdRes.ok) return holdRes;
    const activeHold = deps.db
      .select({ id: disputeHolds.id })
      .from(disputeHolds)
      .where(and(eq(disputeHolds.orderId, order.id), eq(disputeHolds.status, 'active')))
      .get();
    holdId = activeHold?.id ?? holdId;
  }

  deps.db
    .insert(disputeResponses)
    .values({
      id: `dsr_${crypto.randomUUID()}`,
      disputeId: row.id,
      authorId: actor.id,
      authorRole: actor.id === row.buyerId ? 'buyer' : 'seller',
      kind: 'appeal',
      bodyAr: input.reasonAr,
      evidenceJson: JSON.stringify(input.evidence ?? []),
      createdAt: nowIso,
    })
    .run();

  deps.db
    .update(disputeCases)
    .set({
      status: 'appealed',
      appealCount: row.appealCount + 1,
      appealedById: actor.id,
      appealReasonAr: input.reasonAr,
      appealedAt: nowIso,
      holdId,
      holdReleasedAt: null,
      updatedAt: nowIso,
    })
    .where(eq(disputeCases.id, row.id))
    .run();

  const updated = deps.db.select().from(disputeCases).where(eq(disputeCases.id, row.id)).get()!;
  const refreshedOrder = deps.db.select().from(orders).where(eq(orders.id, row.orderId)).get();

  return {
    ok: true as const,
    dispute: toDisputeSummaryDto(updated, refreshedOrder, nowIso),
  };
}

export function resolveDisputeAppeal(
  deps: DisputeServiceDeps,
  staff: DisputeActor,
  disputeId: string,
  input: {
    outcome: 'upheld' | 'overturned' | 'modified';
    decidedRemedy: DisputeRemedy;
    decidedRefundAgorot?: number;
    appealDecisionAr: string;
  },
) {
  if (!isStaffActor(staff)) {
    return {
      ok: false as const,
      status: 403 as const,
      error: 'البت في الاستئناف مخصص لفريق الإدارة فقط.',
    };
  }

  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const row = deps.db.select().from(disputeCases).where(eq(disputeCases.id, disputeId)).get();
  if (!row) {
    return { ok: false as const, status: 404 as const, error: 'قضية النزاع غير موجودة.' };
  }

  if (staff.id === row.buyerId || staff.id === row.sellerId) {
    return { ok: false as const, status: 403 as const, error: 'يجب أن يبتّ في النزاع موظف ليس طرفاً فيه.' };
  }

  if (row.status !== 'appealed') {
    return {
      ok: false as const,
      status: 409 as const,
      error: 'لا يوجد استئناف مفتوح على هذه القضية.',
    };
  }

  const order = deps.db.select().from(orders).where(eq(orders.id, row.orderId)).get();
  const refundRemedy = isRefundRemedy(input.decidedRemedy);
  const amount = refundDecision(deps, row.orderId, input.decidedRemedy, input.decidedRefundAgorot);
  if (!amount.ok) return amount;
  const decidedRefundAgorot = amount.value;

  const sameRemedy = input.decidedRemedy === row.decidedRemedy;
  const sameAmount = decidedRefundAgorot === (row.decidedRefundAgorot ?? 0);
  if (input.outcome === 'upheld' && (!sameRemedy || !sameAmount)) {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'تأييد القرار لا يسمح بتغيير الحل أو مبلغ الاسترداد.',
    };
  }
  if (input.outcome === 'overturned' && sameRemedy && sameAmount) {
    return {
      ok: false as const,
      status: 400 as const,
      error: 'إلغاء القرار يتطلب تغيير الحل أو مبلغ الاسترداد.',
    };
  }

  let holdId = row.holdId;
  let holdReleasedAt: string | null = row.holdReleasedAt;
  if (!refundRemedy && order?.isDisputed) {
    const rel = settlementService.releaseOrderDisputeHold(deps, row.orderId, input.appealDecisionAr);
    if (!rel.ok) {
      return rel;
    }
    holdReleasedAt = nowIso;
  } else if (
    refundRemedy && order &&
    order.status === 'completed' &&
    (order.paymentStatus === 'collected' || order.paymentStatus === 'partially_refunded') &&
    !order.isDisputed
  ) {
    const hold = settlementService.placeOrderDisputeHold(
      { db: deps.db, sqlite: deps.sqlite, now: deps.now },
      staff.id,
      staff.role,
      order.id,
      `تجميد تسوية لقرار استئناف بالاسترداد #${row.id.slice(0, 8)}`,
    );
    if (!hold.ok) return hold;
    const activeHold = deps.db
      .select({ id: disputeHolds.id })
      .from(disputeHolds)
      .where(and(eq(disputeHolds.orderId, order.id), eq(disputeHolds.status, 'active')))
      .get();
    holdId = activeHold?.id ?? holdId;
    holdReleasedAt = null;
  }

  deps.db
    .update(disputeCases)
    .set({
      status: 'final_closed',
      decidedRemedy: input.decidedRemedy,
      decidedRefundAgorot,
      appealDecisionAr: input.appealDecisionAr,
      appealDecidedById: staff.id,
      appealDecidedAt: nowIso,
      refundProcessingStatus: refundRemedy ? 'pending_cash_refund' : 'not_applicable',
      holdId,
      holdReleasedAt,
      updatedAt: nowIso,
    })
    .where(eq(disputeCases.id, row.id))
    .run();

  const updated = deps.db.select().from(disputeCases).where(eq(disputeCases.id, row.id)).get()!;
  const refreshedOrder = deps.db.select().from(orders).where(eq(orders.id, row.orderId)).get();

  return {
    ok: true as const,
    outcome: input.outcome,
    dispute: toDisputeSummaryDto(updated, refreshedOrder, nowIso),
    holdKeptForRefund: refundRemedy,
    holdReleased: !refundRemedy && Boolean(holdReleasedAt),
  };
}
