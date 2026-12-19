import { getOrderRefundSummary } from './refund-service';
import { eq } from 'drizzle-orm';
import {
  canAdjudicateDispute,
  isRefundRemedy,
  type BuyerReliabilityEventType,
  type BuyerReliabilityFaultSource,
  type DisputeRemedy,
  type DisputeStatus,
} from '../../domain/disputes/rules';
import { disputeCases } from '../db/dispute-schema';
import { orders } from '../db/schema';
import * as settlementService from './settlement-service';
import {
  type DisputeServiceDeps,
  type DisputeActor,
  isStaffActor,
  toDisputeSummaryDto,
} from './dispute-context';
import { recordBuyerReliabilityEvent } from './dispute-reliability';

export function refundDecision(
  deps: DisputeServiceDeps,
  orderId: string,
  remedy: DisputeRemedy,
  requested?: number | null,
) {
  if (!isRefundRemedy(remedy)) return { ok: true as const, value: 0 };
  const summary = getOrderRefundSummary(deps, orderId);
  if (!summary.ok) return summary;
  const remaining = summary.remainingRefundableCashAgorot;
  const value = requested ?? remaining;
  if (value <= 0 || value > remaining || (remedy === 'full_refund' && value !== remaining)) {
    return { ok: false as const, status: 400 as const, error: 'مبلغ القرار لا يطابق الرصيد المتبقي للاسترداد.' };
  }
  return { ok: true as const, value };
}

export function adjudicateDisputeCase(
  deps: DisputeServiceDeps,
  staff: DisputeActor,
  disputeId: string,
  input: {
    decidedRemedy: DisputeRemedy;
    decidedRefundAgorot?: number;
    decisionSummaryAr: string;
    overrideResponseWindow?: boolean;
    buyerReliabilityEvent?: {
      eventType: BuyerReliabilityEventType;
      faultSource: BuyerReliabilityFaultSource;
      notesAr: string;
    };
  },
) {
  if (!isStaffActor(staff)) {
    return {
      ok: false as const,
      status: 403 as const,
      error: 'إصدار قرارات النزاع مخصص لفريق الإدارة فقط.',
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

  const gate = canAdjudicateDispute({
    status: row.status as DisputeStatus,
    responseDueAt: row.responseDueAt,
    nowIso,
    overrideResponseWindow: input.overrideResponseWindow,
  });
  if (!gate.ok) {
    return { ok: false as const, status: 409 as const, error: gate.error };
  }

  const order = deps.db.select().from(orders).where(eq(orders.id, row.orderId)).get();
  const refundRemedy = isRefundRemedy(input.decidedRemedy);
  const amount = refundDecision(deps, row.orderId, input.decidedRemedy, input.decidedRefundAgorot);
  if (!amount.ok) return amount;
  const decidedRefundAgorot = amount.value;

  // A refund keeps the hold until cash changes hands.
  let holdReleasedAt: string | null = row.holdReleasedAt;
  if (!refundRemedy && order?.isDisputed) {
    const rel = settlementService.releaseOrderDisputeHold(deps, row.orderId, input.decisionSummaryAr);
    if (!rel.ok) {
      return rel;
    }
    holdReleasedAt = nowIso;
  }

  deps.db
    .update(disputeCases)
    .set({
      status: 'decided',
      decidedRemedy: input.decidedRemedy,
      decidedRefundAgorot,
      decisionSummaryAr: input.decisionSummaryAr,
      decidedById: staff.id,
      decidedAt: nowIso,
      refundProcessingStatus: refundRemedy ? 'pending_cash_refund' : 'not_applicable',
      holdReleasedAt,
      updatedAt: nowIso,
    })
    .where(eq(disputeCases.id, row.id))
    .run();

  if (input.buyerReliabilityEvent) {
    recordBuyerReliabilityEvent(deps, staff, {
      buyerId: row.buyerId,
      orderId: row.orderId,
      disputeId: row.id,
      ...input.buyerReliabilityEvent,
    });
  }

  const updated = deps.db.select().from(disputeCases).where(eq(disputeCases.id, row.id)).get()!;
  const refreshedOrder = deps.db.select().from(orders).where(eq(orders.id, row.orderId)).get();

  return {
    ok: true as const,
    dispute: toDisputeSummaryDto(updated, refreshedOrder, nowIso),
    holdKeptForRefund: refundRemedy,
    holdReleased: !refundRemedy && Boolean(holdReleasedAt),
  };
}
