import crypto from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  isRefundRemedy,
  type DisputeRemedy,
  type DisputeResponseKind,
  type DisputeStatus,
} from '../../domain/disputes/rules';
import type { DisputeEvidenceItem } from '../../shared/contracts/disputes';
import { disputeCases, disputeResponses } from '../db/dispute-schema';
import { orders } from '../db/schema';
import * as settlementService from './settlement-service';
import {
  type DisputeServiceDeps,
  type DisputeActor,
  isStaffActor,
  getParticipantRole,
} from './dispute-context';
import { refundDecision } from './dispute-decisions';
import { enqueueNotificationEvent } from './notification-queue-service';

export function addDisputeResponse(
  deps: DisputeServiceDeps,
  actor: DisputeActor,
  disputeId: string,
  input: {
    kind?: DisputeResponseKind;
    bodyAr: string;
    evidence?: DisputeEvidenceItem[];
    proposedRemedy?: DisputeRemedy;
    proposedAmountAgorot?: number;
  },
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
      error: 'لا تملك صلاحية الرد على هذه القضية.',
    };
  }

  if (row.status === 'final_closed') {
    return {
      ok: false as const,
      status: 409 as const,
      error: 'أُغلقت القضية بقرار نهائي ولا تقبل ردوداً جديدة.',
    };
  }

  const kind: DisputeResponseKind = input.kind ?? 'response';
  if (kind === 'admin_note' && !isStaffActor(actor)) {
    return {
      ok: false as const,
      status: 403 as const,
      error: 'ملاحظات الإدارة مخصصة لفريق الإدارة فقط.',
    };
  }

  const responseId = `dsr_${crypto.randomUUID()}`;
  deps.db
    .insert(disputeResponses)
    .values({
      id: responseId,
      disputeId: row.id,
      authorId: actor.id,
      authorRole: participantRole,
      kind,
      bodyAr: input.bodyAr,
      evidenceJson: JSON.stringify(input.evidence ?? []),
      proposedRemedy: input.proposedRemedy ?? null,
      proposedAmountAgorot: input.proposedAmountAgorot ?? null,
      createdAt: nowIso,
    })
    .run();

  const isCounterparty =
    actor.id !== row.openedById && (actor.id === row.buyerId || actor.id === row.sellerId);

  let nextStatus = row.status as DisputeStatus;
  let respondedAt = row.respondedAt;
  const triggerAlreadyNotifiesOpener = row.status === 'open_awaiting_response' && isCounterparty;

  if (triggerAlreadyNotifiesOpener) {
    nextStatus = 'responded_under_review';
    respondedAt = nowIso;
    deps.db
      .update(disputeCases)
      .set({
        status: nextStatus,
        respondedAt,
        updatedAt: nowIso,
      })
      .where(eq(disputeCases.id, row.id))
      .run();
  } else {
    deps.db
      .update(disputeCases)
      .set({ updatedAt: nowIso })
      .where(eq(disputeCases.id, row.id))
      .run();
  }

  if (kind !== 'admin_note') {
    const recipients = [...new Set([row.buyerId, row.sellerId])].filter(
      (id) => id !== actor.id && !(triggerAlreadyNotifiesOpener && id === row.openedById),
    );
    for (const recipientUserId of recipients) {
      enqueueNotificationEvent(deps.sqlite, {
        recipientUserId,
        category: 'disputes',
        eventType: 'dispute_replied',
        entityType: 'dispute',
        entityId: row.id,
        dedupeKey: `dispute_reply:${responseId}:${recipientUserId}`,
        titleAr: 'رد جديد على الشكوى',
        bodyAr: 'أُضيف رد جديد على الشكوى. افتح صفحة الإرجاع والشكاوى للمراجعة.',
        actionPath: `/disputes?disputeId=${row.id}`,
      }, new Date(nowIso));
    }
  }

  return {
    ok: true as const,
    responseId,
    status: nextStatus,
    respondedAt,
  };
}

export function acceptMutualAgreement(
  deps: DisputeServiceDeps,
  actor: DisputeActor,
  disputeId: string,
  input?: { responseId?: string; confirmationNoteAr?: string },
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
      error: 'الموافقة على التسوية الودية مخصصة لطرفي النزاع فقط.',
    };
  }

  if (row.status !== 'open_awaiting_response' && row.status !== 'responded_under_review') {
    return {
      ok: false as const,
      status: 409 as const,
      error: 'لا يمكن توثيق اتفاق ودي في الحالة الحالية للقضية.',
    };
  }

  const proposals = deps.db
    .select()
    .from(disputeResponses)
    .where(
      and(
        eq(disputeResponses.disputeId, row.id),
        eq(disputeResponses.kind, 'agreement_proposal'),
      ),
    )
    .orderBy(desc(disputeResponses.createdAt), desc(sql`rowid`))
    .all();

  const newest = proposals[0];
  if (!newest || !newest.proposedRemedy) {
    return {
      ok: false as const,
      status: 404 as const,
      error: 'لا يوجد مقترح اتفاق ودي متاح للقبول.',
    };
  }

  if (input?.responseId && input.responseId !== newest.id) {
    return {
      ok: false as const,
      status: 409 as const,
      error: 'تم تجاوز هذا المقترح بمقترح أحدث.',
    };
  }

  const targetProposal = newest;

  if (targetProposal.authorId !== (actor.id === row.buyerId ? row.sellerId : row.buyerId)) {
    return {
      ok: false as const,
      status: 409 as const,
      error: 'يجب أن يوافق الطرف الآخر على مقترح الاتفاق.',
    };
  }

  const agreedRemedy = targetProposal.proposedRemedy as DisputeRemedy;
  const order = deps.db.select().from(orders).where(eq(orders.id, row.orderId)).get();
  const amount = refundDecision(deps, row.orderId, agreedRemedy, targetProposal.proposedAmountAgorot);
  if (!amount.ok) return amount;
  const agreedAmount = amount.value;
  const refundRemedy = isRefundRemedy(agreedRemedy);

  let holdReleasedAt: string | null = null;
  if (!refundRemedy && order?.isDisputed) {
    const rel = settlementService.releaseOrderDisputeHold(deps, row.orderId, 'اتفاق ودي بدون استرداد نقدي');
    if (!rel.ok) {
      return rel;
    }
    holdReleasedAt = nowIso;
  }

  const noteAr =
    input?.confirmationNoteAr?.trim() ||
    `تم توثيق اتفاق الطرفين على الحل المقترح (${targetProposal.bodyAr}).`;

  deps.db
    .insert(disputeResponses)
    .values({
      id: `dsr_${crypto.randomUUID()}`,
      disputeId: row.id,
      authorId: actor.id,
      authorRole: actor.id === row.buyerId ? 'buyer' : 'seller',
      kind: 'agreement_accepted',
      bodyAr: noteAr,
      evidenceJson: '[]',
      proposedRemedy: agreedRemedy,
      proposedAmountAgorot: agreedAmount,
      createdAt: nowIso,
    })
    .run();

  deps.db
    .update(disputeCases)
    .set({
      status: 'mutual_agreement',
      decidedRemedy: agreedRemedy,
      decidedRefundAgorot: refundRemedy ? agreedAmount : 0,
      decisionSummaryAr: noteAr,
      decidedAt: nowIso,
      refundProcessingStatus: refundRemedy ? 'pending_cash_refund' : 'not_applicable',
      holdReleasedAt: holdReleasedAt ?? row.holdReleasedAt,
      updatedAt: nowIso,
    })
    .where(eq(disputeCases.id, row.id))
    .run();

  return {
    ok: true as const,
    disputeId: row.id,
    status: 'mutual_agreement' as const,
    decidedRemedy: agreedRemedy,
    decidedRefundAgorot: refundRemedy ? agreedAmount : 0,
    refundProcessingStatus: refundRemedy
      ? ('pending_cash_refund' as const)
      : ('not_applicable' as const),
    holdKeptForRefund: refundRemedy,
  };
}
