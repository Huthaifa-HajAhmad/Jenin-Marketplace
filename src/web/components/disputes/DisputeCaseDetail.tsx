import { Scale } from 'lucide-react';
import { isRefundRemedy } from '@domain/disputes/rules';
import { InlineError } from '@web/components/InlineMessages';
import { BuyerReliabilityPanel } from '@web/components/disputes/BuyerReliabilityPanel';
import { AcceptAgreementBar, AppealForm, ResponseForm, ResponseTimeline } from '@web/components/disputes/CaseResponses';
import { CaseClaim, CaseDeadlineAndHold, CaseDecision, CaseHeader } from '@web/components/disputes/DisputeCaseOverview';
import { AppealResolutionPanel, StaffDecisionPanel } from '@web/components/disputes/StaffDecisionPanels';
import { StaffCashRefundPanel } from '@web/components/disputes/StaffCashRefundPanel';
import type { DisputePageState } from '@web/components/disputes/use-dispute-page';
import { Card, EmptyState } from '@web/components/ui';
import type { DisputeCaseDto, DisputeDetailResponse } from '@web/lib/disputes-api';

type CaseProps = { page: DisputePageState; dispute: DisputeCaseDto; detail: DisputeDetailResponse | undefined };

/** True while a case still waits for a reply or a staff decision. */
function isAwaitingDecision(dispute: DisputeCaseDto) {
  return dispute.status === 'open_awaiting_response' || dispute.status === 'responded_under_review';
}

/** The newest settlement proposal, but only when the other side made it. */
function proposalFromOtherSide(detail: DisputeDetailResponse | undefined, userId: string | undefined) {
  const newest = detail?.responses ? [...detail.responses].reverse().find((r) => r.kind === 'agreement_proposal') : undefined;
  return newest && newest.authorId !== userId ? newest : undefined;
}

function PendingCashRefund({ page, dispute }: CaseProps) {
  const remedy = dispute.decidedRemedy;
  if (!page.isStaff || dispute.refundProcessingStatus !== 'pending_cash_refund') return null;
  if (!remedy || !isRefundRemedy(remedy)) return null;
  return (
    <StaffCashRefundPanel
      remedy={remedy}
      dispute={dispute}
      refund={page.actions.cashRefund}
      staffReceipts={Boolean(page.me.data?.staffReceipts)}
    />
  );
}

/** What the buyer or seller can do: accept a proposal, reply, or appeal once. */
function PartyActions({ page, dispute, detail }: CaseProps) {
  const { actions, user } = page;
  const proposal = proposalFromOtherSide(detail, user?.id);
  const isParty = user?.id === dispute.buyerId || user?.id === dispute.sellerId;
  return (
    <>
      {proposal && isAwaitingDecision(dispute) && (
        <AcceptAgreementBar
          onAccept={() => actions.acceptAgreement.mutate(proposal.id)}
          pending={actions.acceptAgreement.isPending}
        />
      )}
      {dispute.status !== 'final_closed' && <ResponseForm draft={actions.response} />}
      {dispute.canAppeal && isParty && <AppealForm draft={actions.appeal} />}
    </>
  );
}

/** Staff-only tools: decide the case, rule on an appeal, and note the buyer's reliability. */
function StaffActions({ page, dispute, detail }: CaseProps) {
  if (!page.isStaff) return null;
  const canOverrideWindow = dispute.status === 'open_awaiting_response' && !dispute.isResponseOverdue;
  return (
    <>
      {isAwaitingDecision(dispute) && (
        <StaffDecisionPanel decision={page.actions.decision} canOverrideWindow={canOverrideWindow} />
      )}
      {dispute.status === 'appealed' && <AppealResolutionPanel resolution={page.actions.appealResolution} />}
      {detail?.buyerReliability && (
        <BuyerReliabilityPanel summary={detail.buyerReliability.summary} note={page.actions.reliability} />
      )}
    </>
  );
}

function CaseCard(props: CaseProps) {
  const { dispute, detail } = props;
  return (
    <Card tier="raised" className="space-y-5">
      <CaseHeader dispute={dispute} />
      <CaseDeadlineAndHold dispute={dispute} />
      <CaseClaim dispute={dispute} order={detail?.order} />
      <CaseDecision dispute={dispute} />
      <PendingCashRefund {...props} />
      <ResponseTimeline responses={detail?.responses} />
      <PartyActions {...props} />
      <StaffActions {...props} />
    </Card>
  );
}

function CaseDetailBody({ page }: { page: DisputePageState }) {
  const { detail } = page;
  const dispute = detail.data?.dispute ?? null;
  if (!page.effectiveDisputeId) {
    return (
      <Card>
        <EmptyState icon={Scale} title="اختر قضية من القائمة" headingLevel={3} />
      </Card>
    );
  }
  if (detail.isError) {
    return (
      <Card>
        <InlineError>{(detail.error as Error).message}</InlineError>
      </Card>
    );
  }
  if (detail.isLoading || !dispute) {
    return (
      <Card>
        <p role="status" className="py-6 text-center text-body text-ink-muted">
          جارٍ تحميل تفاصيل القضية...
        </p>
      </Card>
    );
  }
  return <CaseCard page={page} dispute={dispute} detail={detail.data} />;
}

/** The open case with every action the signed-in user may take on it. */
export function DisputeCaseDetail({ page }: { page: DisputePageState }) {
  return (
    <div
      id="dispute-detail-panel"
      className={!page.effectiveDisputeId ? 'hidden lg:block lg:col-span-7' : 'lg:col-span-7'}
    >
      <CaseDetailBody page={page} />
    </div>
  );
}
