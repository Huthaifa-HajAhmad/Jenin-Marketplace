import type Database from 'better-sqlite3';
import {
  canSubmitAppeal,
  describeReturnEligibilityAr,
  type DisputeReason,
  type DisputeRemedy,
  type DisputeStatus,
  type RefundProcessingStatus,
} from '../../domain/disputes/rules';
import type { DisputeEvidenceItem } from '../../shared/contracts/disputes';
import type { AppDb } from '../db/connection';
import { disputeCases } from '../db/dispute-schema';
import { orders } from '../db/schema';

export interface DisputeServiceDeps {
  db: AppDb;
  sqlite: Database.Database;
  now?: () => Date;
}

export interface DisputeActor {
  id: string;
  role: 'user' | 'staff' | 'admin';
}

export function isStaffActor(actor: DisputeActor): boolean {
  return actor.role === 'staff' || actor.role === 'admin';
}

export function parseEvidenceJson(raw: string): DisputeEvidenceItem[] {
  return JSON.parse(raw) as DisputeEvidenceItem[];
}

export function getParticipantRole(
  actor: DisputeActor,
  buyerId: string,
  sellerId: string,
): 'buyer' | 'seller' | 'staff' | null {
  if (actor.id === buyerId) return 'buyer';
  if (actor.id === sellerId) return 'seller';
  if (isStaffActor(actor)) return 'staff';
  return null;
}

export function toDisputeSummaryDto(
  row: typeof disputeCases.$inferSelect,
  order: typeof orders.$inferSelect | undefined,
  nowIso: string,
  extra?: {
    buyerAlias?: string;
    sellerDisplayName?: string;
    primaryTitleAr?: string;
    responseCount?: number;
  },
) {
  const isResponseOverdue =
    row.status === 'open_awaiting_response' &&
    new Date(nowIso).getTime() >= new Date(row.responseDueAt).getTime();

  return {
    id: row.id,
    orderId: row.orderId,
    buyerId: row.buyerId,
    sellerId: row.sellerId,
    buyerAlias: extra?.buyerAlias,
    sellerDisplayName: extra?.sellerDisplayName,
    primaryTitleAr: extra?.primaryTitleAr,
    openedById: row.openedById,
    openedByRole: row.openedByRole,
    reason: row.reason as DisputeReason,
    requestedRemedy: row.requestedRemedy as DisputeRemedy,
    detailsAr: row.detailsAr,
    evidence: parseEvidenceJson(row.evidenceJson),
    disputedAmountAgorot: row.disputedAmountAgorot,
    holdId: row.holdId,
    holdActive: Boolean(order?.isDisputed && !row.holdReleasedAt),
    status: row.status as DisputeStatus,
    responseDueAt: row.responseDueAt,
    isResponseOverdue,
    respondedAt: row.respondedAt,
    decidedRemedy: (row.decidedRemedy as DisputeRemedy | null) ?? null,
    decidedRefundAgorot: row.decidedRefundAgorot,
    decisionSummaryAr: row.decisionSummaryAr,
    decidedAt: row.decidedAt,
    refundProcessingStatus: row.refundProcessingStatus as RefundProcessingStatus,
    appealCount: row.appealCount,
    canAppeal: row.refundProcessingStatus !== 'completed' && canSubmitAppeal({
      status: row.status as DisputeStatus,
      appealCount: row.appealCount,
    }).ok,
    appealedById: row.appealedById,
    appealReasonAr: row.appealReasonAr,
    appealedAt: row.appealedAt,
    appealDecisionAr: row.appealDecisionAr,
    appealDecidedAt: row.appealDecidedAt,
    holdReleasedAt: row.holdReleasedAt,
    returnGuidanceAr: order
      ? describeReturnEligibilityAr({
          sellerChannel: order.sellerChannel,
          reason: row.reason as DisputeReason,
        })
      : undefined,
    responseCount: extra?.responseCount ?? 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
